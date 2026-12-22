import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { createStudio } from '../server.mjs'
import { once } from 'node:events'

const custom = {
  bri: 63,
  blocks: ['#ff0000', '#000000', '#00ff00', '#ffffff'].map((color) => ({ color, length: 2 })),
}
const native = { bri: 52, blocks: custom.blocks.slice(0, 2) }
const resume = { action: 'resume', id: 42 }
const pause = { action: 'pause', id: 42 }
async function setup(t, options) {
  const f = await fixture({ playlist: true, ...options })
  t.after(() => f.close())
  f.request = (path, body) =>
    fetch(f.url + '/api/' + path, {
      headers: { 'Content-Type': 'application/json', 'X-PixLlama': 'studio' },
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
    })
  f.get = async () => (await f.request('controller')).json()
  f.post = async (path, body, status = 200) => {
    const response = await f.request(path, body)
    const value = await response.json()
    assert.equal(response.status, status, JSON.stringify(value))
    return value
  }
  return f
}
test('manual pixels cancel rotation even at unchanged brightness, and resume across server restarts', async (t) => {
  const f = await setup(t)
  f.device.state.bri = 161
  const playing = (await f.get()).playlist
  assert.deepEqual(playing, {
    id: 42,
    name: 'Demo loop',
    current: 'Ocean',
    next: 'Sunset',
  })
  const held = (await f.post('apply', { look: custom, count: 300 })).playlist
  assert.deepEqual(held, { id: 42, name: playing.name, override: true })
  assert.equal(f.writes[0].seg[0].fx, 0)
  assert.equal(f.writes[1].seg[0].i[0], 0)
  assert.equal(f.writes[2].seg[0].i[0], 256)
  assert.equal(f.device.state.pl, -1)
  const reboot = await createStudio({ dataDir: f.dataDir, controller: f.controller })
  reboot.listen(0, '127.0.0.1')
  await once(reboot, 'listening')
  t.after(() => reboot.close())
  f.url = 'http://127.0.0.1:' + reboot.address().port
  assert.deepEqual((await f.get()).playlist, held)
  assert.deepEqual((await f.post('playlist', resume)).playlist, playing)
  assert.deepEqual(f.writes.at(-1), { ps: 42, seg: [{ id: 0, frz: false }] })
  assert.equal(f.device.state.seg[0].frz, false)
  f.device.state.pl = -1
  assert.equal((await f.get()).playlist, null)
})
test('pause retains effect, native edits preserve resume, and stale requests never play arbitrary presets', async (t) => {
  const f = await setup(t)
  await f.get()
  await f.post('playlist', resume, 409)
  await f.post('playlist', { action: 'skip', id: 42 }, 400)
  await f.post('playlist', { action: 'pause', id: 10 }, 409)
  assert.equal(f.writes.length, 0)
  assert.equal((await f.post('playlist', pause)).playlist.override, true)
  assert.deepEqual(f.writes[0], { v: true, seg: [{ id: 0, fx: 0 }] })
  await f.post('playlist', pause, 409)
  await f.post('playlist', { ...resume, id: 10 }, 409)
  f.device.info.mac = 'other-device'
  assert.equal((await f.get()).playlist, null)
  await f.post('playlist', resume, 409)
  f.device.info.mac = 'private-test-mac'
  assert.equal(f.writes.length, 1)
  await f.post('playlist', resume)
  const result = await f.post('apply', { look: native, count: 300 })
  assert.equal(result.playlist.override, true)
  assert.equal(f.writes.length, 3)
  assert.equal((await f.post('apply', { look: custom, count: 300 })).playlist.override, true)
  const before = f.writes.length
  f.presets[42].playlist.ps.reverse()
  await f.post('playlist', resume, 409)
  delete f.presets[42]
  await f.post('playlist', resume, 409)
  assert.equal(f.writes.length, before)
  f.device.state.pl = 8
  assert.equal((await f.get()).playlist.id, 8)
  await f.post('playlist', resume, 409)
  f.device.state.pl = -1
  assert.equal((await f.get()).playlist, null)
  assert.equal(f.writes.length, before)
})
test('reject unsaved playlists, external freezes, and interrupted cancellations before sending pixels', async (t) => {
  const f = await setup(t, { ignoresFx: true })
  f.device.state.pl = 0
  await f.post('apply', { look: custom, count: 300 }, 409)
  f.device.state.pl = 42
  f.device.state.seg[0].frz = true
  await f.post('playlist', pause, 409)
  f.device.state.seg[0].frz = false
  assert.equal(f.writes.length, 0)
  await f.post('apply', { look: custom, count: 300 }, 502)
  assert.equal(f.writes.length, 1)
  assert.equal(f.writes[0].seg[0].i, undefined)
  assert.equal((await f.get()).playlist.id, 42)
})
test('shuffle and ambiguous sequences never promise a next preset', async (t) => {
  for (const patch of [{ r: 1 }, { ps: [10, 11, 10] }, { dur: [0] }, { ps: [11, 10], repeat: 1 }]) {
    const f = await setup(t)
    Object.assign(f.presets[42].playlist, patch)
    const data = await f.get()
    assert.equal(data.playlist.next, undefined)
    assert.equal(data.playlist.current, 'Ocean')
    assert.equal(JSON.stringify(data).includes('private-test-mac'), false)
  }
})

test('two devices cannot resume twice or interrupt an incoming schedule with stale controls', async (t) => {
  const f = await setup(t)
  await f.get()
  await f.post('apply', { count: 300, look: custom })
  const replies = await Promise.all([f.request('playlist', resume), f.request('playlist', resume)])
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409])
  assert.equal(f.writes.filter((w) => w.ps === 42).length, 1)
  await f.post('playlist', pause)
  const total = f.writes.length
  f.device.state.pl = 8
  await f.post('playlist', resume, 409)
  await f.post('playlist', pause, 409)
  assert.equal(f.writes.length, total)
  assert.equal(f.device.state.pl, 8)
})

test('power cycling an override never restores old pixels over a newly scheduled playlist', async (t) => {
  const f = await setup(t)
  await f.get()
  await f.post('apply', { look: custom, count: 300 })
  await f.post('power', { on: false })
  await f.post('playlist', resume, 409)
  const total = f.writes.length
  f.device.state.pl = 42
  await f.post('power', { on: true })
  assert.equal(f.writes.length, total + 1)
  assert.equal(f.writes.at(-1).seg, undefined)
  assert.equal((await f.get()).playlist.id, 42)
  assert.equal(f.device.state.seg[0].frz, false)
})
