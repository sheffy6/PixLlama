import { test } from 'node:test'
import assert from 'node:assert/strict'
import { data, fixture } from './fixture.mjs'
import { chase2ColorIndex, effects, validLook, nativeState } from '../src/catalog.mjs'
const look = { fx: 80, pal: 52, sx: 45, ix: 72, bri: 80, colors: ['#1234ff', '#000000', '#000000'] }
test('every curated effect maps to a supported segment with the correct ID', () => {
  const device = data()
  for (const e of effects) {
    const result = nativeState({ ...look, fx: e.id, pal: e.pal, sx: e.sx, ix: e.ix }, device)
    assert.equal(result.seg[0].fx, e.id)
    assert.equal(result.seg[0].pal, e.pal)
    assert.equal(result.seg[0].sx, e.id === 83 ? 3 : Math.round((e.sx * 255) / 100))
    assert.deepEqual(result.seg[0].col[0], [18, 52, 255])
    assert.equal(result.bri, 204)
    assert.equal(result.seg[0].id, 0)
    assert.equal(result.seg[0].start, undefined)
    assert.equal(result.seg[0].stop, undefined)
  }
})
test('Chase 2 moves two alternating bands one LED per WLED step, including older scenes', () => {
  const chase = effects.find((effect) => effect.id === 37)
  assert.equal(chase.colors.length, 2)
  const saved = { ...look, fx: 37, pal: 0, colors: [...chase.colors, '#ffd69b'] }
  assert.ok(validLook(saved))
  const row = (seconds, speed, intensity, length = 8) =>
    Array.from({ length }, (_, i) => chase2ColorIndex(i, seconds, speed, intensity)).join('')
  assert.equal(row(0, 0, 0), '01010101')
  assert.equal(row(0.304, 0, 15), '01010101')
  assert.equal(row(0.305, 0, 15), '10101010')
  assert.equal(row(0, 255, 16), '00110011')
  assert.equal(row(0.05, 255, 16), '10011001')
  assert.equal(row(0.2, 255, 16), '00110011')
  assert.equal(row(0, 255, 255, 32), '0'.repeat(16) + '1'.repeat(16))
})
test('reject invalid settings and mismatched segment layouts', () => {
  for (const patch of [
    { fx: 255 },
    { pal: 0 },
    { bri: -2 },
    { bri: 400 },
    { ix: 140 },
    { colors: ['#ffffff'] },
    { colors: ['red', 'blue', 'black'] },
  ]) {
    assert.equal(validLook({ ...look, ...patch }), false)
  }
  const d = data()
  d.state.seg.push({ ...d.state.seg[0], id: 2 })
  assert.throws(() => nativeState(look, d), /one full-length, ungrouped segment/)
  d.state.seg.pop()
  d.effects[80] = 'Unknown'
  assert.throws(() => nativeState(look, d), /WLED version/)
})
test('studio isolation, cross-device persistence, API checks and controlled apply', async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  const headers = { 'X-PixLlama': 'studio', 'Content-Type': 'application/json' }
  const call = (path, body, extra = {}) =>
    fetch(f.url + '/api/' + path, {
      headers: { ...headers, ...extra },
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
    })
  assert.equal((await fetch(f.url + '/api/studio')).status, 403)
  for (const directory of ['.pixllama', '.luma']) {
    assert.equal((await fetch(f.url + '/' + directory + '/studio.json')).status, 404)
  }
  const oldClient = { headers: { 'X-Luma': 'studio' } }
  assert.equal((await fetch(f.url + '/api/studio', oldClient)).status, 200)
  assert.equal((await call('studio', undefined, { Origin: 'https://example.org' })).status, 403)
  const controller = await (await call('controller')).json()
  assert.equal(controller.count, 300)
  assert.equal(
    (await call('studio', { revision: 0, action: 'save', name: 'Holiday', look })).status,
    200,
  )
  assert.equal((await call('studio', { revision: 0, action: 'save', name: 'Stale', look })).status, 409)
  const layout = {
    paths: [
      [
        [0, 0.5],
        [1, 0.5],
      ],
    ],
    shade: 20,
    photo: null,
  }
  const storeLayout = (pitchInches) =>
    call('studio', {
      revision: 1,
      action: 'layout',
      layout: { ...layout, pitchInches },
    })
  assert.equal((await storeLayout(-2)).status, 400)
  assert.equal(
    (
      await call('studio', {
        revision: 1,
        action: 'layout',
        layout: { paths: [[[0, 1]]], shade: 0, photo: null },
      })
    ).status,
    400,
  )
  assert.equal((await storeLayout(2)).status, 200)
  const { scenes, layout: saved } = await (await call('studio')).json()
  assert.equal(saved.pitchInches, 2)
  assert.equal(scenes[0].name, 'Holiday')
  assert.equal((await call('apply', { count: 50, look })).status, 409)
  assert.equal((await call('apply', { count: 300, look: { ...look, fx: 999 } })).status, 400)
  f.device.state.seg[0].grp = 5
  assert.equal((await call('apply', { count: 300, look })).status, 409)
  assert.equal(f.writes.length, 0)
  f.device.state.seg[0].grp = 1
  assert.equal((await call('apply', { count: 300, look })).status, 200)
  assert.equal(f.writes.length, 1)
  assert.equal(f.writes[0].seg[0].fx, 80)
  assert.equal(f.writes[0].bri, 204)
  assert.equal(f.writes[0].tt, 0)
  assert.equal(f.writes[0].transition, undefined)
})

test('global power keeps the effect intact with no preflight or follow-up and accepts only booleans', async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  const power = (on) =>
    fetch(f.url + '/api/power', {
      method: 'POST',
      headers: { 'X-PixLlama': 'studio', 'Content-Type': 'application/json' },
      body: JSON.stringify({ on, seg: [], bri: 0 }),
    })
  f.device.state.seg.push({ ...f.device.state.seg[0], id: 1 })
  const prev = structuredClone(f.device.state)
  for (const bad of ['off', 0, null, undefined]) assert.equal((await power(bad)).status, 400)
  assert.equal(f.writes.length, 0)
  for (const on of [false, true]) {
    const result = await power(on)
    assert.equal(result.status, 200)
    assert.deepEqual(await result.json(), { ok: true, on })
    assert.deepEqual(f.device.state, { ...prev, on })
    assert.deepEqual(f.writes.at(-1), { on, tt: 0, v: true })
  }
  assert.equal(f.writes.length, 2)
  assert.equal(f.reads.length, 0)
})
