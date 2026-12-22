import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { automationAccess } from '../automation.mjs'
import { call, fixture } from './fixture.mjs'

async function setup(t, options) {
  const f = await fixture({ secure: true, playlist: true, ...options })
  t.after(() => f.close())
  const owner = async (path, data, expected = 200) => {
    const { status, body } = await call(f, 'localhost', path, { data })
    assert.equal(status, expected)
    return body
  }
  const key = await owner('automation', { action: 'create' })
  const auth = { Authorization: 'Bearer ' + key.token }
  const send = (data, headers = auth, path = 'control') =>
    call(f, '127.0.0.1', path, { headers, data, studio: false })
  const command = async (data, expected = 200) => {
    const { status, body } = await send(data)
    assert.equal(status, expected, body.error)
    return body
  }
  const [{ list }] = await owner('imports')
  const save = async (list, revision = 0) =>
    (await owner('studio', { action: 'savePlaylist', revision, list })).playlists[0]
  return { ...f, key, auth, send, command, owner, save, list }
}

test('only HTTPS with a separate, revocable token can reach the playback interface', async (t) => {
  const { key, auth, send, owner, dataDir, writes, url } = await setup(t)
  const path = dataDir + '/automation-access.json'
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  assert.equal((await readFile(path, 'utf8')).includes(key.token), false)
  const access = automationAccess(dataDir)
  access.authorize(auth.Authorization)()
  assert.equal((await owner('automation')).token, undefined)
  assert.equal(key.urls[0], url.replace('localhost', '127.0.0.1') + '/api/control')
  await owner('automation', { action: 'create' }, 409)
  await owner('automation', { action: 'revoke', id: 'other' }, 409)
  for (const headers of [{}, { 'X-PixLlama': 'studio' }, { Authorization: 'Bearer ' + 'a'.repeat(43) }])
    assert.equal((await send(undefined, headers)).status, 401)
  assert.equal((await send(undefined, { ...auth, Origin: url })).status, 403)
  assert.equal((await send(undefined, auth, 'control?token=test')).status, 403)
  for (const target of [
    'studio',
    'settings',
    'power',
    'automation',
    'show',
    'devices',
    'session',
    'playing',
  ]) {
    const r = await send(undefined, { ...auth, 'X-PixLlama': 'studio' }, target)
    assert.equal(r.status, 401)
  }
  assert.deepEqual((await send()).body, { playing: null, error: null, playlists: [] })
  const revoke = await owner('automation', { action: 'revoke', id: key.id })
  assert.equal(revoke.id, null)
  await owner('automation', { action: 'create' })
  assert.equal((await send()).status, 401)
  assert.equal(writes.length, 0)
})

test('calendar title or id starts the same server player, retries are safe, stop confirms lights off', async (t) => {
  const { command, owner, list, save, writes, device, presets } = await setup(t)
  const original = structuredClone(presets)
  const { name, id } = await save(list)
  assert.deepEqual((await command()).playlists, [{ name, id }])
  for (const invalid of [
    { action: 'power' },
    { action: 'start' },
    { action: 'start', name, id },
    { action: 'start', name, look: {} },
    { action: 'stop', runId: null },
    { action: 'stop', id },
  ])
    await command(invalid, 400)
  await command({ action: 'start', name: 'other' }, 404)
  assert.equal(writes.length, 0)
  const { playing } = await command({ action: 'start', name })
  assert.equal(playing.scene, 'Ocean')
  assert.equal(playing.automated, true)
  assert.deepEqual(await owner('show'), playing)
  assert.deepEqual((await command({ action: 'start', id })).playing, playing)
  assert.equal(device.state.pl, -1)
  await command({ action: 'stop', runId: 'stale' }, 409)
  assert.equal(writes.length, 1)
  const stopped = await command({ action: 'stop', runId: playing.runId })
  assert.equal(stopped.playing, null)
  assert.equal(stopped.offConfirmed, true)
  assert.equal(device.state.on, false)
  const retried = await command({ action: 'stop', runId: playing.runId }, 200)
  assert.equal(retried.playing, null)
  assert.equal(retried.offConfirmed, false)
  assert.equal((await command({ action: 'stop' })).offConfirmed, false)
  assert.equal(writes.length, 2)
  assert.ok(writes.every((w) => w.ps === undefined && w.playlist === undefined))
  assert.deepEqual(presets, original)
  await save(list, 1)
  await command({ action: 'start', name }, 409)
  const second = (await command({ action: 'start', id })).playing
  assert.notEqual(second.runId, playing.runId)
  assert.ok(device.state.on)
  await command({ action: 'stop', runId: playing.runId }, 409)
  await owner('show', { action: 'stop', runId: second.runId })
  assert.equal(device.state.on, false)
})

test('revocation cancels automated playback and leaves manual control intact', async (t) => {
  const { owner, command, key, save, list, writes, device } = await setup(t)
  const { id } = await save({ ...list, cues: list.cues.map((c) => ({ ...c, seconds: 1, fade: 0 })) })
  await command({ action: 'start', id })
  await owner('automation', { action: 'revoke', id: key.id })
  assert.equal((await owner('show')).id, undefined)
  await command({ action: 'stop' }, 401)
  await delay(1150)
  assert.equal(writes.length, 1)
  assert.equal(device.state.on, true)
  const next = await owner('automation', { action: 'create' })
  const { targetId, count } = await owner('controller')
  const manual = await owner('show', { action: 'start', id, revision: 1, targetId, count })
  await owner('automation', { action: 'revoke', id: next.id })
  assert.equal((await owner('show')).runId, manual.runId)
})

test('plaintext studio cannot create tokens or operate automation', async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  for (const path of ['control', 'automation']) {
    const r = await fetch(f.url + '/api/' + path, {
      method: 'POST',
      headers: { 'X-PixLlama': 'studio', 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create' }),
    })
    assert.equal(r.status, 403)
  }
})

test('revoking access during controller preflight prevents a pending automation write', async (t) => {
  const gate = Promise.withResolvers()
  const waiting = Promise.withResolvers()
  let pause = false
  const { owner, command, key, save, list, writes } = await setup(t, {
    beforeReadReply: async () => {
      if (pause) {
        waiting.resolve()
        await gate.promise
      }
    },
  })
  const { id } = await save(list)
  pause = true
  const start = command({ action: 'start', id }, 409)
  await waiting.promise
  try {
    await command({ action: 'start', id }, 409)
    await owner('automation', { action: 'revoke', id: key.id })
  } finally {
    gate.resolve()
  }
  await start
  assert.equal(writes.length, 0)
})

test('a stale WLED action or queued Live edit cannot cancel automation, and manual runs stay manual', async (t) => {
  const { owner, save, list, command, writes } = await setup(t)
  const { id } = await save(list)
  const { playing } = await command({ action: 'start', id })
  await owner('playlist', { action: 'resume', id: 42 }, 409)
  await owner('apply', { live: true, count: 300, look: list.cues[0].look }, 409)
  assert.equal((await command()).playing.runId, playing.runId)
  assert.equal(writes.length, 1)
  await command({ action: 'stop', runId: playing.runId })
  const { count, targetId } = await owner('controller')
  const manual = await owner('show', { action: 'start', revision: 1, id, count, targetId })
  await command({ action: 'start', id }, 409)
  await command({ action: 'stop' }, 409)
  await command({ action: 'stop', runId: manual.runId }, 409)
  assert.equal((await command()).playing.runId, manual.runId)
})

for (const offset of [1, 2])
  test('revocation after WLED request ' + offset + ' prevents remaining pixel writes', async (t) => {
    const gate = Promise.withResolvers(),
      waiting = Promise.withResolvers()
    const { owner, save, list, key, command, writes } = await setup(t, {
      beforeWriteReply: async (n) => {
        if (n === offset) {
          waiting.resolve()
          await gate.promise
        }
      },
    })
    const look = { bri: 71, blocks: [1, 2, 3, 4].map((length) => ({ length, color: '#de3914' })) }
    const { id } = await save({ ...list, cues: [{ ...list.cues[0], look }] })
    const start = command({ action: 'start', id }, 409)
    await waiting.promise
    try {
      await command({ action: 'start', id }, 409)
      await owner('automation', { action: 'revoke', id: key.id })
    } finally {
      gate.resolve()
    }
    await start
    assert.equal(writes.length, offset)
  })
