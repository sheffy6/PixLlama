import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { connect } from 'node:net'
import { bookmarkTarget, redirectServer, configuredPorts } from '../transport.mjs'
import { call, fixture } from './fixture.mjs'

function http(port, { method = 'GET', path = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path,
        method,
        headers,
        agent: false,
        signal: AbortSignal.timeout(4000),
      },
      (res) => {
        let data = ''
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data }))
      },
    )
    req.on('error', reject)
    req.end(body)
  })
}

test('bare HTTP names and IPs redirect to the configured HTTPS port only for local clients', () => {
  const names = ['studio.local', '192.168.0.20', 'localhost']
  const lan = { remoteAddress: '192.168.0.5', localPort: 80 }
  for (const host of names.slice(0, 2)) {
    assert.equal(bookmarkTarget(names, host, lan, 4174), 'https://' + host + ':4174/#')
    assert.equal(bookmarkTarget(names, host + ':80', lan, 443), 'https://' + host + '/#')
    assert.equal(bookmarkTarget(names, host, { ...lan, localPort: 8080 }, 4174), undefined)
    assert.equal(bookmarkTarget(names, host, { ...lan, remoteAddress: '203.0.113.1' }, 4174), undefined)
  }
  for (const host of [
    'example.org',
    'studio.local.evil.test',
    'localhost',
    '127.0.0.1',
    'studio.local:4174',
  ])
    assert.equal(bookmarkTarget(names, host, lan, 4174), undefined)
  const local = { remoteAddress: '127.0.0.1', localPort: 4173 }
  for (const host of ['localhost:4173', '127.0.0.1:4173'])
    assert.equal(bookmarkTarget([], host, local, 4174), 'https://localhost:4174/#')
})

test('one port handles HTTPS normally and redirects only HTTP entry pages, including fragmented requests', async (t) => {
  const f = await fixture({ secure: true })
  t.after(() => f.close())
  const port = Number(new URL(f.url).port)
  const home = f.url.replace('localhost', '127.0.0.1')
  const result = await Promise.all([
    http(port),
    http(port, {
      method: 'HEAD',
      path: '/index.html?next=https://example.org',
      headers: { Host: 'LOCALHOST:' + port },
    }),
    call(f, 'localhost', 'session'),
    call(f, '127.0.0.1', 'session'),
  ])
  assert.equal(result[0].headers.location, home + '/#')
  assert.equal(result[1].headers.location, f.url + '/#')
  for (const r of result.slice(0, 2)) {
    assert.equal(r.status, 302)
    assert.equal(r.headers['cache-control'], 'no-store')
    assert.equal(r.headers['referrer-policy'], 'no-referrer')
    assert.equal(r.headers['set-cookie'], undefined)
    assert.equal(r.data, '')
  }
  assert.equal(result[2].body.role, 'owner')
  assert.equal(result[3].body.role, 'unpaired')
  const socket = connect({ host: '127.0.0.1', port, signal: AbortSignal.timeout(4000) })
  await once(socket, 'connect')
  socket.write('G')
  await new Promise((resolve) => setImmediate(resolve))
  socket.write('ET / HTTP/1.1\r\nHost: localhost:' + port + '\r\n\r\n')
  let response = ''
  for await (const chunk of socket) response += chunk
  assert.match(response, /^HTTP\/1\.1 302 /)
  assert.ok(response.includes('Location: ' + f.url + '/#'))
  assert.equal(f.writes.length, 0)
})

test('redirect-only listener and shared port reject commands, credentials and unknown destinations', async (t) => {
  const f = await fixture({ secure: true })
  t.after(() => f.close())
  const port = Number(new URL(f.url).port)
  const separate = redirectServer(['studio.local'], port)
  separate.listen(0, '127.0.0.1')
  await once(separate, 'listening')
  t.after(() => separate.close())
  const extra = separate.address().port
  const ok = await http(extra, { headers: { Host: 'studio.local:' + extra } })
  assert.equal(ok.headers.location, 'https://studio.local:' + port + '/#')
  const invitation = (await call(f, 'localhost', 'invite', { data: { role: 'family' } })).body
  const pair = { code: new URL(invitation.urls[0]).hash.slice('#pair='.length), name: 'Phone' }
  for (const listener of [port, extra]) {
    const headers = {
      Host: 'localhost:' + listener,
      'X-PixLlama': 'studio',
      'Content-Type': 'application/json',
    }
    const post = (path, data) => ({ path, method: 'POST', headers, body: JSON.stringify(data) })
    for (const attempt of [
      { path: '/api/session', headers },
      { path: '/api/studio', headers },
      { path: '/api/control', headers },
      { path: '/mark.svg', headers },
      { path: '//example.org', headers },
      { path: 'http://example.org/', headers },
      { headers: { ...headers, Host: 'example.org:' + listener } },
      { headers: { ...headers, Host: 'localhost:1' } },
      { headers: { ...headers, Authorization: 'Bearer invalid' } },
      { headers: { ...headers, Expect: '100-continue' } },
      post('/', {}),
      post('/api/pair', pair),
      post('/api/login', {}),
      post('/api/admin-password', { action: 'reset' }),
      post('/api/power', { on: false }),
    ]) {
      const r = await http(listener, attempt)
      assert.equal(r.status, 404, attempt.path)
      assert.equal(r.headers.location, undefined)
      assert.equal(r.headers['set-cookie'], undefined)
      assert.equal(r.data, '')
    }
  }
  assert.equal((await call(f, '127.0.0.1', 'pair', { data: pair })).status, 200)
  assert.equal(f.writes.length, 0)
})

test('port edits are local-only, validated, reversible and take effect on the next launch', async (t) => {
  const f = await fixture({ secure: true })
  t.after(() => f.close())
  const owner = (data) => call(f, 'localhost', 'network', { data })
  const active = (await owner()).body
  assert.equal(active.editable, true)
  assert.equal(active.pending, null)
  const next = { https: active.https, http: active.https === 18888 ? 18889 : 18888 }
  for (const [https, http] of [
    [443, 8080],
    [8080, 8080],
    [1250, 80],
    [8443, -1],
    [65536, 0],
    [8443, '8080'],
    [null, 0],
    [8443.5, 0],
  ]) {
    assert.equal((await owner({ https, http })).status, 400)
  }
  assert.equal((await owner({ https: Number(new URL(f.controller).port), http: 0 })).status, 409)
  assert.equal(
    (
      await call(f, 'localhost', 'network', {
        data: next,
        headers: { Origin: 'https://untrusted.local' },
      })
    ).status,
    403,
  )
  assert.equal((await call(f, '127.0.0.1', 'network')).status, 401)
  for (const role of ['family', 'guest', 'admin']) {
    const link = (await call(f, 'localhost', 'invite', { data: { role } })).body.urls[0]
    const code = new URLSearchParams(new URL(link).hash.slice(1)).get('pair')
    const pair = await call(f, '127.0.0.1', 'pair', { data: { code, name: role } })
    const cookie = pair.cookie.split(';')[0]
    const read = await call(f, '127.0.0.1', 'network', { cookie })
    assert.equal(read.status, role === 'admin' ? 200 : 403)
    if (role === 'admin') assert.equal(read.body.editable, false)
    assert.equal((await call(f, '127.0.0.1', 'network', { cookie, data: next })).status, 403)
  }
  assert.equal((await owner()).body.pending, null)
  const result = (await owner(next)).body
  assert.deepEqual(result.pending, next)
  assert.equal(result.http, 0)
  assert.equal(configuredPorts(f.dataDir, {}).http, next.http)
  assert.equal((await owner({ https: active.https, http: 0 })).body.pending, null)
  assert.equal(configuredPorts(f.dataDir, {}).http, 0)
  assert.equal(f.writes.length, 0)
})
