import { test } from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:https'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fixture } from './fixture.mjs'
import { trustedDevices } from '../trusted-devices.mjs'

const codeOf = (invite) => new URLSearchParams(new URL(invite.urls[0]).hash.slice(1)).get('pair')
function call(f, host, path, { data, cookie, headers } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: host,
        ...(headers?.Host && { servername: 'localhost' }),
        port: new URL(f.url).port,
        family: 4,
        ca: f.ca,
        agent: false,
        path: '/api/' + path,
        method: data ? 'POST' : 'GET',
        timeout: 5000,
        headers: {
          'X-PixLlama': 'studio',
          'Content-Type': 'application/json',
          ...(cookie && { Cookie: cookie }),
          ...headers,
        },
      },
      (res) => {
        if (path === 'playing' && res.statusCode === 200) return resolve(res)
        const parts = []
        res.on('data', (chunk) => parts.push(chunk))
        res.on('end', () => {
          const bytes = Buffer.concat(parts)
          const cookie = res.headers['set-cookie']?.[0]
          const body = res.headers['content-type'] === 'application/json' ? JSON.parse(bytes) : bytes
          resolve({ status: res.statusCode, body, cookie })
        })
      },
    )
    req.on('error', reject)
    req.on('timeout', () => req.destroy(new Error('Request timeout')))
    req.end(JSON.stringify(data))
  })
}
test('one-use invitations expire, cancel and replace. Sessions survive restarts until expiry or removal', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-access-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let clock = 10000
  const open = () => trustedDevices(dir, () => clock)
  let trust = open()
  const invite = () => trust.createInvite('guest', ['https://test.local'])
  const expired = invite()
  let cookie
  const redeem = (invite) =>
    trust.pair(
      { code: codeOf(invite), name: 'Tablet' },
      {
        setHeader: (name, value) => {
          cookie = value.split(';')[0]
        },
      },
    )
  clock += 300000
  assert.throws(() => redeem(expired), { status: 403 })
  const canceled = invite()
  trust.cancel(canceled.id)
  assert.throws(() => redeem(canceled), { status: 403 })
  const replaced = invite()
  const current = invite()
  trust.cancel(replaced.id)
  assert.throws(() => redeem(replaced), { status: 403 })
  redeem(current)
  assert.throws(() => redeem(current), { status: 403 })
  const another = invite()
  trust = open()
  assert.throws(() => redeem(another), { status: 403 })
  assert.equal(trust.identify({ headers: { cookie } }).role, 'guest')
  clock += 12 * 3600 * 1000
  assert.equal(trust.identify({ headers: { cookie } }), undefined)
  assert.equal(trust.list().devices.length, 0)
})

test('HTTPS separates the owner, family and guest. Revoke terminates active feeds', async (t) => {
  const f = await fixture({ secure: true })
  t.after(() => f.close())
  const owner = (path, data) => call(f, 'localhost', path, { data })
  const phone = (path, options) => call(f, '127.0.0.1', path, options)
  assert.equal((await owner('session')).body.role, 'owner')
  assert.equal((await phone('session')).body.role, 'unpaired')
  assert.deepEqual(
    (await owner('issuer')).body,
    new (await import('node:crypto')).X509Certificate(f.ca).raw,
  )
  for (const path of ['devices', 'studio', 'playing', 'revision', 'controller', 'issuer', 'remote']) {
    assert.equal(
      (
        await phone(path, {
          headers: { Authorization: 'Bearer retired-token', 'X-Forwarded-For': '127.0.0.1' },
        })
      ).status,
      401,
    )
  }
  assert.equal((await phone('power', { data: { on: true } })).status, 401)
  assert.equal((await phone('studio', { headers: { Origin: 'https://other.test' } })).status, 403)
  assert.equal((await phone('studio', { headers: { Host: 'example.org' } })).status, 403)
  assert.equal((await owner('invite', { role: 'owner' })).status, 400)
  const invite = (await owner('invite', { role: 'family' })).body
  const data = { name: 'My iPhone', code: codeOf(invite) }
  assert.equal(new URL(invite.urls[0]).protocol, 'https:')
  assert.equal((await phone('pair', { data: { ...data, name: '  ' } })).status, 400)
  assert.equal((await phone('pair', { data, headers: { Origin: 'https://example.org' } })).status, 403)
  const race = await Promise.all([phone('pair', { data }), phone('pair', { data })])
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 403])
  const session = race.find((r) => r.status === 200)
  assert.match(
    session.cookie,
    /^__Host-studio-device=.*; Max-Age=15552000; Path=\/; Secure; HttpOnly; SameSite=Strict$/,
  )
  const cookie = session.cookie.split(';')[0]
  const store = join(f.dataDir, 'devices.json')
  assert.equal((await stat(store)).mode & 0o777, 0o600)
  const saved = await readFile(store, 'utf8')
  for (const secret of [cookie.split('=')[1], data.code]) assert.ok(!saved.includes(secret))
  assert.equal((await phone('studio', { cookie })).status, 200)
  assert.equal((await phone('session', { cookie })).body.role, 'family')
  for (const path of ['devices', 'invite', 'revoke', 'cancel', 'issuer', 'settings'])
    assert.equal((await phone(path, { cookie })).status, 403)
  assert.equal((await phone('invite', { cookie, data: { role: 'family' } })).status, 403)
  const invite2 = (await owner('invite', { role: 'guest' })).body
  const guestSession = await phone('pair', { data: { code: codeOf(invite2), name: 'Guest' } })
  const guest = (path, data) => phone(path, { cookie: guestSession.cookie.split(';')[0], data })
  for (const path of [
    'studio',
    'controller',
    'playing',
    'devices',
    'issuer',
    'revision',
    'settings',
    'imports',
    'show',
  ])
    assert.equal((await guest(path)).status, 403)
  for (const path of ['apply', 'revoke', 'studio', 'invite', 'playlist', 'settings', 'show'])
    assert.equal((await guest(path, {})).status, 403)
  assert.equal((await guest('remote/scene', { id: 'absent' })).status, 404)
  assert.equal(f.writes.length, 0)
  const look = { fx: 80, pal: 52, sx: 45, ix: 72, bri: 64, colors: ['#ffd498', '#000000', '#000000'] }
  const { body: project } = await owner('studio', { revision: 0, action: 'save', name: 'Lights', look })
  const { body: remote } = await guest('remote')
  assert.deepEqual(remote.scenes, [{ id: project.scenes[0].id, name: 'Lights' }])
  assert.equal(remote.layout, undefined)
  assert.equal((await guest('power', { on: false })).status, 200)
  assert.equal((await guest('remote/brightness', { percent: 50 })).status, 409)
  assert.equal(
    (await guest('remote/scene', { id: remote.scenes[0].id, look: { ...look, fx: 9 } })).status,
    200,
  )
  assert.equal(f.device.state.seg[0].fx, 80)
  assert.equal((await guest('remote/brightness', { percent: 50 })).status, 200)
  assert.equal(f.device.state.bri, 128)
  const list = await owner('devices')
  assert.equal(list.body.devices.length, 2)
  assert.equal(list.body.devices[0].digest, undefined)
  const stream = await phone('playing', { cookie })
  const reader = stream[Symbol.asyncIterator]()
  assert.equal(JSON.parse((await reader.next()).value).count, 300)
  assert.equal((await owner('revoke', { id: session.body.id })).status, 200)
  assert.ok(JSON.parse((await reader.next()).value).unpaired)
  assert.equal((await reader.next()).done, true)
  assert.equal((await phone('studio', { cookie })).status, 401)
  assert.equal((await phone('power', { cookie, data: { on: false } })).status, 401)
  assert.equal((await guest('remote')).status, 200)
  assert.match((await guest('logout', {})).cookie, /Max-Age=0/)
  assert.equal((await guest('remote')).status, 401)
  assert.equal((await owner('devices')).body.devices.length, 0)
})

test('only the server can enroll or revoke admins, who can manage family devices', async (t) => {
  const f = await fixture({ secure: true })
  t.after(() => f.close())
  const local = (path, data) => call(f, 'localhost', path, { data })
  const lan = (path, options) => call(f, '127.0.0.1', path, options)
  const invite = (await local('invite', { role: 'admin' })).body
  const admin = await lan('pair', { data: { name: 'Desk', code: codeOf(invite) } })
  assert.equal(admin.body.role, 'admin')
  const cookie = admin.cookie.split(';')[0]
  const manage = (path, data) => lan(path, { cookie, data })
  assert.equal((await manage('devices')).status, 200)
  assert.equal((await manage('studio')).status, 200)
  assert.equal((await manage('settings')).status, 200)
  assert.equal((await manage('invite', { role: 'admin' })).status, 403)
  assert.equal((await manage('revoke', { id: admin.body.id })).status, 403)
  const family = (await manage('invite', { role: 'family' })).body
  const child = await lan('pair', { data: { name: 'Phone', code: codeOf(family) } })
  assert.equal(child.body.role, 'family')
  assert.equal((await manage('revoke', { id: child.body.id })).status, 200)
  assert.equal((await local('revoke', { id: admin.body.id })).status, 200)
  assert.equal((await manage('studio')).status, 401)
})
