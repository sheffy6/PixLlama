import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { gzipSync } from 'node:zlib'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { execFileSync } from 'node:child_process'
import { offer, appFiles, modules, unpack, checkRuntime } from '../updates/releases.mjs'
import { manager } from '../updates/manager.mjs'
import { workers } from '../updates/worker.mjs'
import { configuredPorts, loadTransport } from '../transport.mjs'
import { call, fixture } from './fixture.mjs'

const initial = { tag: 'v0.1.0', seq: 5 }
const hash = 'a'.repeat(64)
const stable = { tag: 'v0.1.1', seq: 7, hash, notes: 'notes' }
const preview = { tag: 'v0.1.1-unstable.8', seq: 8, hash, notes: 'notes' }
const list = [stable, preview].map((r) => ({
  tag_name: r.tag,
  name: 'PixLlama ' + r.tag + ' · build ' + r.seq,
  body: r.notes,
  prerelease: r === preview,
  assets: [{ name: 'pixllama.json.gz', digest: 'sha256:' + hash }, { name: 'pixllama.sigstore.json' }],
}))
const install = { action: 'install', tag: stable.tag, hash }
function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pixllama-update-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function setup(t, options = {}) {
  const dataDir = directory(t)
  const project = join(dataDir, 'studio.json')
  writeFileSync(project, '{"scenes":[]}')
  let idle = true,
    started = []
  const worker = {
    start: async (dir) => started.push(dir),
    stop: async () => {},
    freeze: async () => idle,
    unfreeze() {},
  }
  const config = {
    dataDir,
    worker,
    initial,
    find: async (current, unstable, floor) => offer(list, current, unstable, floor),
    stage: async (root) => mkdtempSync(join(root, 'build-')),
    ...options,
  }
  const app = manager(config)
  return { ...app, project, config, started, idle: (v) => (idle = v) }
}
const automatic = { action: 'preference', key: 'automatic', value: true }
const unstable = { action: 'preference', key: 'unstable', value: true }

test('0.1.x advances through double-digit patches on the stable channel', () => {
  const current = { tag: 'v0.1.9', seq: 20 }
  const patch = { ...list[0], name: 'PixLlama v0.1.10 · build 21', tag_name: 'v0.1.10' }
  const upcoming = { ...list[1], tag_name: 'v0.1.11-unstable.22' }
  assert.equal(offer([upcoming, patch], current, false).tag, patch.tag_name)
  assert.equal(offer([upcoming, patch], current, true).tag, upcoming.tag_name)
  assert.equal(offer([patch], { tag: 'v0.1.11', seq: 0 }, false), null)
})

test('release policy rejects partial, mismatched, draft, duplicate, old and unselected prereleases', () => {
  assert.deepEqual(offer(list, initial, false), stable)
  assert.deepEqual(offer(list, initial, true), preview)
  assert.equal(offer(list, preview, false), null)
  assert.equal(offer(list, initial, true, 8), null)
  assert.equal(
    offer(
      [...list, { ...list[1], tag_name: 'v0.1.1-unstable.6' }].filter((r) => r !== list[1]),
      { tag: stable.tag, seq: 0 },
      true,
    ),
    null,
  )
  assert.equal(
    offer(
      [
        { ...list[1], prerelease: false },
        { ...list[0], draft: true },
        { ...list[0], assets: [] },
      ],
      initial,
      true,
    ),
    null,
  )
  assert.equal(
    offer(
      [
        { ...list[0], tag_name: 'v0.0.9' },
        { ...list[0], tag_name: '../x' },
      ],
      initial,
      false,
    ),
    null,
  )
  const versions = [
    { version: 'v26.10.2', security: false },
    { version: 'v26.10.1', security: true },
    { version: 'v26.10.0', security: false },
  ]
  checkRuntime(versions, 'v26.10.1')
  assert.throws(() => checkRuntime(versions, 'v26.10.0'))
  assert.throws(() => checkRuntime([], 'v26.10.1'))
})
test('image identity and file allowlist are enforced before writing to disk', () => {
  const sha = '5'.repeat(40)
  const files = Object.fromEntries(
    [...appFiles, ...modules.map((m) => 'node_modules/' + m + '/package.json'), 'dist/index.html'].map(
      (n) => [n, ''],
    ),
  )
  const pack = () => gzipSync(JSON.stringify({ schema: 1, sha, files, ...stable }))
  assert.equal(unpack(pack(), stable, sha).seq, stable.seq)
  assert.throws(() => unpack(pack(), preview, sha))
  assert.throws(() => unpack(pack(), stable, '6'.repeat(40)))
  for (const bad of [
    'dist/../../outside',
    'dist//file',
    'node_modules/ws/../a',
    'server.key',
    'dist/a\\b',
  ]) {
    files[bad] = ''
    assert.throws(() => unpack(pack(), stable, sha))
    delete files[bad]
  }
})
test('manual by default, switching channels persists without installation, invalid commands rejected', async (t) => {
  const a = setup(t)
  assert.equal(a.request().automatic, false)
  assert.equal(a.request().unstable, false)
  await a.tick()
  assert.equal(a.request().checked, 0)
  a.request(unstable)
  await a.settled()
  assert.deepEqual(a.request().available, preview)
  assert.equal(manager(a.config).request().unstable, true)
  assert.deepEqual(a.started, [])
  assert.throws(() => a.request(install))
  assert.throws(() => a.request({ ...automatic, value: 'yes' }))
  assert.throws(() => a.request({ ...automatic, key: '__proto__' }))
  assert.throws(() => a.request({ action: 'restore', tag: '../outside' }))
  a.request({ ...unstable, value: false })
  await a.settled()
  assert.deepEqual(a.request().available, stable)
  assert.throws(() => a.request({ ...install, hash: 'b'.repeat(64) }))
})
test('staging does not interrupt new playback, concurrent installs or subsequent edits', async (t) => {
  const a = setup(t, {
    stage: async (root) => {
      a.idle(false)
      return mkdtempSync(join(root, 'build-'))
    },
  })
  a.request({ action: 'check' })
  await a.settled()
  a.request(install)
  assert.throws(() => a.request(install))
  await a.settled()
  assert.equal(a.request().queued, 'install')
  assert.equal(a.started.length, 0)
  a.request({ action: 'cancel' })
  assert.equal(a.request().queued, undefined)
  assert.equal(a.request().tag, initial.tag)
})
test('automatic updates wait for idle, survive restart and restore previous with current data', async (t) => {
  const a = setup(t)
  a.idle(false)
  a.request(automatic)
  await a.settled()
  assert.equal(a.request().queued, 'install')
  assert.equal(a.started.length, 0)
  a.idle(true)
  const next = manager(a.config)
  await next.tick()
  assert.equal(next.request().tag, stable.tag)
  assert.equal(next.request().previous, initial.tag)
  writeFileSync(a.project, '{"scenes":[1]}')
  next.request({ action: 'restore', tag: initial.tag })
  await next.settled()
  assert.equal(next.request().tag, initial.tag)
  assert.equal(next.request().automatic, false)
  assert.equal(readFileSync(a.project, 'utf8'), '{"scenes":[1]}')
  assert.equal(statSync(join(a.config.dataDir, 'updates/before-update.json')).mode & 0o777, 0o600)
  next.request({ action: 'check' })
  await next.settled()
  assert.equal(next.request().available, null)
})
test('auto + unstable selects the newest checked preview and fails closed on verification failure', async (t) => {
  const a = setup(t, {
    stage: async (_root, target) => {
      assert.deepEqual(target, preview)
      throw new Error('Release verification failed.')
    },
  })
  a.request(unstable)
  await a.settled()
  a.request(automatic)
  await a.settled()
  assert.equal(a.request().tag, initial.tag)
  assert.deepEqual(a.started, [])
  assert.match(a.request().error, /verification failed/)
  assert.equal(a.request().automatic, false)
})
test('failed trial or interrupted activation recovers project, device records and previous version', async (t) => {
  for (const interrupt of [false, true]) {
    const a = setup(t)
    const devices = join(a.config.dataDir, 'devices.json')
    const login = join(a.config.dataDir, 'admin-login.json')
    writeFileSync(login, 'original')
    writeFileSync(devices, 'old')
    let journal
    a.config.worker.start = async (_dir, trial) => {
      if (!trial) return
      writeFileSync(a.project, 'damaged')
      writeFileSync(devices, 'changed')
      writeFileSync(login, 'changed')
      journal = readFileSync(join(a.config.dataDir, 'updates/state.json'))
      throw Error('bad release')
    }
    a.request(automatic)
    await a.settled()
    if (interrupt) {
      writeFileSync(join(a.config.dataDir, 'updates/state.json'), journal)
      writeFileSync(a.project, 'damaged')
      writeFileSync(login, 'damaged')
      await manager(a.config).start()
    }
    const current = manager(a.config).request()
    assert.equal(current.tag, initial.tag)
    assert.equal(current.automatic, false)
    assert.match(current.error, /restored/i)
    assert.equal(readFileSync(a.project, 'utf8'), '{"scenes":[]}')
    assert.equal(readFileSync(devices, 'utf8'), 'old')
    assert.equal(readFileSync(login, 'utf8'), 'original')
  }
})
test('only owner or paired administrator can request an update. Restart guard also covers automation', async (t) => {
  let blocked = false
  const f = await fixture({
    secure: true,
    updates: { blocked: () => blocked, request: () => ({ tag: initial.tag }) },
  })
  t.after(() => f.close())
  const owner = (path, data) => call(f, 'localhost', path, { data })
  assert.equal((await owner('updates')).body.tag, initial.tag)
  for (const role of ['guest', 'family', 'admin']) {
    const { body } = await owner('invite', { role })
    const code = new URLSearchParams(new URL(body.urls[0]).hash.slice(1)).get('pair')
    const pair = await call(f, '127.0.0.1', 'pair', { data: { code, name: 'Phone' } })
    const cookie = pair.cookie.split(';')[0]
    const change = await call(f, '127.0.0.1', 'updates', { data: { action: 'check' }, cookie })
    assert.equal(change.status, role === 'admin' ? 200 : 403)
  }
  assert.equal((await call(f, '127.0.0.1', 'updates', { data: install })).status, 401)
  blocked = true
  for (const path of ['control', 'power', 'show', 'studio', 'admin-password', 'login'])
    assert.equal((await owner(path, {})).status, 503)
  assert.equal(f.writes.length, 0)
})
test('real supervised HTTPS worker freezes writes, serves the saved studio and restarts', async (t) => {
  const dir = directory(t)
  const key = join(dir, 'key.pem'),
    cert = join(dir, 'cert.pem')
  execFileSync(
    'openssl',
    [
      'req',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-x509',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,DNS:studio.local,DNS:old.local',
      '-out',
      cert,
      '-keyout',
      key,
    ],
    { stdio: 'pipe' },
  )
  const s = createServer()
  s.listen(0, '127.0.0.1')
  await once(s, 'listening')
  const port = s.address().port
  const bookmarks = createServer((socket) => socket.destroy())
  bookmarks.listen(0, '127.0.0.1')
  await once(bookmarks, 'listening')
  const redirectPort = bookmarks.address().port
  const legacy = createServer()
  legacy.listen(0, '127.0.0.1')
  await once(legacy, 'listening')
  const aliasPort = legacy.address().port
  await new Promise((resolve) => legacy.close(resolve))
  await new Promise((resolve) => bookmarks.close(resolve))
  await new Promise((resolve) => s.close(resolve))
  const ca = readFileSync(cert)
  const env = {
    ...process.env,
    TLS_CERT: cert,
    TLS_KEY: key,
    TLS_ISSUER: cert,
    STUDIO_HOST: 'studio.local',
    STUDIO_ALIASES: 'old.local',
    HTTPS_ALIAS_PORT: String(aliasPort),
    WLED_URL: '',
    PORT: String(port),
    HTTP_REDIRECT_PORT: String(redirectPort),
  }
  const worker = workers({
    dataDir: dir,
    ca,
    env,
    request: () => ({ tag: initial.tag }),
    lost: () => assert.fail('unexpected exit'),
  })
  t.after(() => worker.stop())
  const f = { ca, url: 'https://localhost:' + port }
  for (const invalid of ['unexpected.local', 'localhost', 'bad.local:443', 'old.local/', '*.local'])
    assert.throws(() => loadTransport({ ...env, STUDIO_ALIASES: invalid }))
  await worker.start(process.cwd())
  const old = { ca, url: 'https://localhost:' + aliasPort }
  const oldName = { Host: 'old.local:' + aliasPort }
  assert.equal((await call(old, 'localhost', 'session', { headers: oldName })).body.role, 'unpaired')
  assert.equal((await call(f, 'localhost', 'session', { headers: oldName })).status, 403)
  const net = (await call(old, 'localhost', 'network')).body
  assert.equal(net.urls[0], 'https://studio.local:' + port)
  assert.ok(net.aliases.includes('https://old.local:' + aliasPort))
  assert.equal(net.http, redirectPort)
  assert.equal(net.redirect, true)
  assert.equal(net.editable, false)
  assert.equal(
    (await call(old, 'localhost', 'network', { data: { https: 8443, http: 8080 } })).status,
    403,
  )
  assert.equal((await call(old, 'localhost', 'automation')).body.urls[0], net.urls[0] + '/api/control')
  const link = (await call(old, 'localhost', 'invite', { data: { role: 'admin' } })).body.urls[0]
  assert.equal(new URL(link).origin, net.urls[0])
  const code = new URLSearchParams(new URL(link).hash.slice(1)).get('pair')
  const paired = await call(old, 'localhost', 'pair', {
    headers: { ...oldName, Origin: 'https://' + oldName.Host },
    data: { code, name: 'Old phone' },
  })
  assert.equal(paired.status, 200)
  const cookie = paired.cookie.split(';')[0]
  assert.equal(
    (await call(old, 'localhost', 'session', { headers: oldName, cookie })).body.role,
    'admin',
  )
  assert.equal(
    (await call(old, 'localhost', 'network', { headers: { ...oldName, Origin: net.urls[0] }, cookie }))
      .status,
    403,
  )
  assert.equal((await call(f, 'localhost', 'updates')).body.tag, initial.tag)
  const checkBookmarks = async () => {
    for (const p of [port, redirectPort]) {
      const response = await fetch('http://127.0.0.1:' + p, {
        redirect: 'manual',
        signal: AbortSignal.timeout(4000),
      })
      assert.equal(response.status, 302)
      assert.equal(response.headers.get('location'), f.url + '/#')
    }
  }
  await checkBookmarks()
  assert.equal(await worker.freeze(), true)
  assert.equal((await call(f, 'localhost', 'power', { data: { on: true } })).status, 503)
  worker.unfreeze()
  assert.equal((await call(f, 'localhost', 'updates', { data: { action: 'check' } })).status, 200)
  await worker.stop()
  const trial = join(dir, 'trial')
  mkdirSync(join(trial, 'dist'), { recursive: true })
  writeFileSync(join(trial, 'dist/index.html'), 'invalid')
  writeFileSync(join(trial, 'server.mjs'), 'process.exit(1)')
  await assert.rejects(worker.start(trial, true))
  await worker.stop()
  await worker.start(process.cwd())
  assert.equal((await call(f, 'localhost', 'session')).body.role, 'owner')
  await checkBookmarks()
  await worker.stop()
  // An unrelated service on the optional port must never take HTTPS down.
  bookmarks.listen(redirectPort, '0.0.0.0')
  await once(bookmarks, 'listening')
  t.after(() => bookmarks.close())
  await worker.start(process.cwd())
  assert.equal((await call(f, 'localhost', 'session')).body.role, 'owner')
  assert.equal((await call(f, 'localhost', 'network')).body.redirect, false)
})

test('fresh local installs, upgrades, old launchers and explicit service ports stay distinct', (t) => {
  const dir = directory(t)
  const local = { https: 8443, http: 8080, alias: 0, managed: false }
  assert.deepEqual(configuredPorts(dir, {}), local)
  writeFileSync(join(dir, 'studio.json'), '{}')
  assert.deepEqual(configuredPorts(dir, {}), local)
  const legacy = directory(t)
  writeFileSync(join(legacy, 'devices.json'), '[]')
  assert.deepEqual(configuredPorts(legacy, {}), { ...local, https: 4174, http: 0 })
  assert.deepEqual(configuredPorts(dir, { PIXLLAMA_CHILD: '1' }), {
    https: 4174,
    http: 0,
    managed: true,
    alias: 0,
  })
  const env = { PORT: '443', HTTP_REDIRECT_PORT: '80', HTTPS_ALIAS_PORT: '4174' }
  assert.deepEqual(configuredPorts(dir, env), { https: 443, http: 80, alias: 4174, managed: true })
  for (const invalid of [
    { PORT: '80' },
    { HTTP_REDIRECT_PORT: '4174' },
    { PORT: '0' },
    { PORT: 'bad' },
    { HTTPS_ALIAS_PORT: '443' },
    { HTTP_REDIRECT_PORT: '65536' },
  ])
    assert.throws(() => configuredPorts(dir, { ...env, ...invalid }))
})
