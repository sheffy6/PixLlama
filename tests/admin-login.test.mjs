import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { call, fixture } from './fixture.mjs'
import { trustedDevices } from '../trusted-devices.mjs'

const secret = () => randomBytes(24).toString('base64url')
const credentials = (password, remember = false) => ({ name: 'Desk', password, remember })
const token = (result) => result.cookie.split(';')[0]
async function studio(t) {
  const f = await fixture({ secure: true })
  t.after(async () => {
    await f.close()
    assert.deepEqual(f.writes, [])
  })
  const owner = (path, data) => call(f, 'localhost', path, { data })
  const lan = (path, options) => call(f, '127.0.0.1', path, options)
  const pair = async (role) => {
    const link = (await owner('invite', { role })).body.urls[0]
    return lan('pair', {
      data: { code: new URLSearchParams(new URL(link).hash.slice(1)).get('pair'), name: role },
    })
  }
  return { owner, lan, pair, f }
}

test('only a trusted admin or local owner can set up sign-in over HTTPS', async (t) => {
  const { lan, owner, pair } = await studio(t)
  const password = secret()
  const data = { action: 'setup', password }
  assert.deepEqual((await lan('session')).body, { role: 'unpaired', adminLogin: false })
  assert.equal((await lan('admin-password', { data })).status, 401)
  assert.equal((await lan('login', { data: credentials(password) })).status, 403)
  assert.equal((await owner('login', credentials(password))).status, 403)
  for (const role of ['family', 'guest']) {
    const cookie = token(await pair(role))
    assert.equal((await lan('admin-password', { cookie })).status, 403)
    assert.equal((await lan('admin-password', { cookie, data })).status, 403)
    assert.equal((await lan('login', { cookie, data: credentials(password) })).status, 409)
  }
  const cookie = token(await pair('admin'))
  for (const invalid of ['too short', ' '.repeat(17), 'a'.repeat(129), [], null]) {
    assert.equal(
      (await lan('admin-password', { cookie, data: { ...data, password: invalid } })).status,
      400,
    )
  }
  assert.equal(
    (await lan('admin-password', { cookie, data, headers: { Origin: 'https://example.org' } })).status,
    403,
  )
  assert.equal((await lan('admin-password', { cookie, data, studio: false })).status, 403)
  assert.equal((await lan('admin-password', { cookie, data })).status, 200)
  assert.equal((await owner('admin-password', data)).status, 409)
  assert.deepEqual((await lan('session')).body, { role: 'unpaired', adminLogin: true })
  assert.equal((await owner('admin-password')).body.configured, true)
  const url = (await lan('admin-password', { cookie })).body.url
  assert.match(url, /^https:\/\/127\.0\.0\.1:\d+$/)
  const login = credentials(password)
  assert.equal((await lan('login', { data: login, studio: false })).status, 403)
  assert.equal(
    (await lan('login', { data: login, headers: { Origin: 'https://example.org' } })).status,
    403,
  )
  assert.equal(
    (await lan('login', { data: login, headers: { Authorization: 'Bearer test' } })).status,
    401,
  )
  assert.equal((await lan('login?test', { data: login })).status, 403)
  assert.equal((await lan('login', { data: { ...login, remember: 'false' } })).status, 400)
  assert.equal((await lan('login', { data: { ...login, name: '  ' } })).status, 400)
  assert.equal((await lan('admin-password', { cookie, data: { action: 'reset' } })).status, 403)
  const plain = await fixture()
  t.after(() => plain.close())
  const response = await fetch(plain.url + '/api/admin-password', {
    method: 'POST',
    headers: { 'X-PixLlama': 'studio', 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  assert.equal(response.status, 403)
})

test('sessions survive a restart, expose no credentials, and can be revoked independently of QR devices', async (t) => {
  const { owner, pair, lan, f } = await studio(t)
  const admin = await pair('admin')
  const password = secret()
  assert.equal((await owner('admin-password', { action: 'setup', password })).status, 200)
  const wrong = await lan('login', { data: credentials(secret()) })
  assert.equal(wrong.status, 403)
  assert.equal(wrong.cookie, undefined)
  const short = await lan('login', { data: credentials(password) })
  const long = await lan('login', { data: credentials(password, true) })
  assert.match(
    short.cookie,
    /^__Host-studio-device=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict$/,
  )
  assert.match(long.cookie, /; Max-Age=2592000; Path=\/; Secure; HttpOnly; SameSite=Strict$/)
  assert.notEqual(token(short), token(long))
  const account = join(f.dataDir, 'admin-login.json')
  assert.equal((await stat(account)).mode & 0o777, 0o600)
  const file = await readFile(account, 'utf8')
  for (const value of [password, token(long).split('=')[1], token(short).split('=')[1]])
    assert.ok(!file.includes(value))
  const view = await owner('devices')
  assert.equal(view.body.devices.length, 3)
  for (const field of ['digest', 'verifier', 'password', 'salt'])
    assert.ok(!JSON.stringify(view.body).includes(field))
  const store = trustedDevices(f.dataDir)
  for (const result of [short, long]) {
    const cookie = token(result)
    assert.equal(store.identify({ headers: { cookie } }).login, true)
    assert.equal((await lan('session', { cookie })).body.role, 'admin')
    assert.equal((await lan('settings', { cookie })).status, 200)
    assert.equal((await lan('invite', { cookie, data: { role: 'admin' } })).status, 403)
    assert.equal((await lan('revoke', { cookie, data: { id: admin.body.id } })).status, 403)
  }
  assert.equal((await lan('revoke', { cookie: token(short), data: { id: long.body.id } })).status, 200)
  assert.equal((await lan('studio', { cookie: token(long) })).status, 401)
  assert.match((await lan('logout', { cookie: token(short), data: {} })).cookie, /Max-Age=0/)
  assert.equal((await lan('studio', { cookie: token(short) })).status, 401)
  assert.equal((await lan('studio', { cookie: token(admin) })).status, 200)
  assert.equal(trustedDevices(f.dataDir).list().devices.length, 1)
})

test('password rotation and owner recovery close streams, invalidate all password sessions and preserve pairings', async (t) => {
  const { owner, pair, lan, f } = await studio(t)
  const admin = token(await pair('admin'))
  const family = token(await pair('family'))
  const password = secret()
  await owner('admin-password', { action: 'setup', password })
  const cookie = token(await lan('login', { data: credentials(password) }))
  const other = token(await lan('login', { data: credentials(password, true) }))
  const next = secret()
  const change = (current) =>
    lan('admin-password', { cookie, data: { action: 'change', current, password: next } })
  assert.equal((await change(secret())).status, 403)
  assert.equal((await lan('admin-password', { cookie, data: { action: 'reset' } })).status, 403)
  const stream = await lan('playing', { cookie: other })
  const reader = stream[Symbol.asyncIterator]()
  assert.equal(JSON.parse((await reader.next()).value).count, 300)
  assert.equal((await change(password)).status, 200)
  let lines = ''
  for await (const chunk of stream) lines += chunk
  assert.match(lines, /"unpaired":true/)
  for (const revoked of [cookie, other])
    assert.equal((await lan('studio', { cookie: revoked })).status, 401)
  assert.equal((await lan('login', { data: credentials(password) })).status, 403)
  const fresh = token(await lan('login', { data: credentials(next) }))
  assert.deepEqual((await owner('admin-password', { action: 'reset' })).body, { configured: false })
  assert.equal(trustedDevices(f.dataDir).configured(), false)
  assert.equal((await lan('studio', { cookie: fresh })).status, 401)
  assert.equal((await lan('login', { data: credentials(next) })).status, 403)
  for (const existing of [family, admin])
    assert.equal((await lan('studio', { cookie: existing })).status, 200)
  assert.equal(
    (await lan('admin-password', { cookie: admin, data: { action: 'setup', password: secret() } }))
      .status,
    200,
  )
})

test('limits concurrent hashes and repeated failures, rechecks permission, expires both session types and fails closed on corruption', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-login-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let time = 1000
  const open = () => trustedDevices(dir, () => time)
  const trust = open()
  const password = secret()
  const setup = (check) => trust.password({ action: 'setup', password }, check)
  await assert.rejects(
    setup(() => {
      throw new Error('Access lost')
    }),
    /Access lost/,
  )
  assert.equal(open().configured(), false)
  const first = setup(() => {})
  await assert.rejects(
    setup(() => {}),
    { status: 429 },
  )
  await first
  const login = async (value, remember = false) => {
    let cookie
    await trust.signIn(credentials(value, remember), {
      setHeader: (_, header) => {
        cookie = header.split(';')[0]
      },
    })
    return { headers: { cookie } }
  }
  for (let i = 0; i < 5; i++) await assert.rejects(login(secret()), { status: 403 })
  await assert.rejects(login(password), { status: 429 })
  time += 60000
  const short = await login(password)
  const long = await login(password, true)
  time += 12 * 3600 * 1000
  assert.equal(open().identify(short), undefined)
  assert.ok(open().identify(long))
  time += 30 * 86400 * 1000
  assert.equal(open().identify(long), undefined)
  await writeFile(join(dir, 'admin-login.json'), '{}')
  assert.throws(open, /admin login file/)
})
