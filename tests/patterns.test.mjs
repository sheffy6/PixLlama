import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { validLook, nativeState } from '../src/catalog.mjs'
import { pixels } from '../src/pattern.mjs'
const red = { color: '#ff0000', length: 3 }
const green = { color: '#00ff00', length: 3 }
const yellow = { color: '#ffcc00', length: 3 }
const gap = { color: '#000000', length: 5 }
const custom = { blocks: [red, gap, green, yellow], bri: 53 }
function request(f, path, body) {
  return fetch(f.url + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', 'X-PixLlama': 'studio' },
    body: JSON.stringify(body),
  })
}
test('patterns render correct repeats, gaps and partial tails, invalid input is rejected', () => {
  const r = '#ff0000',
    o = '#000000'
  assert.deepEqual(pixels([red, gap], 10), [r, r, r, o, o, o, o, o, r, r])
  for (const blocks of [
    [],
    [null],
    [{ ...red, length: 0 }],
    [{ ...red, length: 1.5 }],
    [{ ...red, color: 'bad' }],
    Array(33).fill(red),
  ]) {
    assert.equal(validLook({ blocks, bri: 100 }), false)
  }
  assert.equal(validLook({ ...custom, fx: 80 }), false)
})
test('solid, unequal two-group, and three-group patterns compile to native effects', async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  const send = (blocks) => request(f, 'apply', { look: { bri: 70, blocks }, count: 300 })
  assert.equal((await send([red])).status, 200)
  assert.equal(f.writes[0].seg[0].fx, 0)
  assert.equal((await send([red, gap])).status, 200)
  const two = f.writes[1].seg[0]
  assert.deepEqual([two.fx, two.sx, two.ix], [83, 2, 4])
  assert.deepEqual(two.col[1], [0, 0, 0])
  assert.equal((await send([red, green, yellow])).status, 200)
  const tri = f.writes[2].seg[0]
  assert.deepEqual([tri.fx, tri.ix], [84, 64])
  assert.deepEqual(tri.col, [
    [255, 0, 0],
    [0, 255, 0],
    [255, 204, 0],
  ])
  assert.equal(nativeState({ bri: 22, blocks: [yellow, red, gap] }, f.device), null)
  assert.equal((await send([{ ...red, length: 301 }])).status, 409)
  assert.equal(f.writes.length, 3)
})
test('custom patterns power up before chunks, survive PixLlama power changes and release on effect selection', async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  const apply = (look) => request(f, 'apply', { look, count: 300 })
  const power = (on) => request(f, 'power', { on })
  f.device.state.on = false
  assert.equal((await apply(custom)).status, 200)
  assert.equal(f.writes.length, 3)
  assert.equal(f.writes[0].on, true)
  assert.equal(f.writes[0].bri, 135)
  assert.equal(f.writes[1].seg[0].i[0], 0)
  assert.equal(f.writes[2].seg[0].i[0], 256)
  const expected = pixels(custom.blocks, 300).map((c) => c.slice(1))
  assert.deepEqual(f.lamps, expected)
  assert.equal((await apply({ ...custom, bri: 31 })).status, 200)
  assert.equal(f.writes.length, 4)
  assert.equal(f.writes.at(-1).bri, 79)
  assert.deepEqual(f.lamps, expected)
  assert.equal((await (await request(f, 'controller')).json()).effect, 'Custom pattern')
  assert.equal((await power(false)).status, 200)
  f.lamps.fill(null)
  assert.equal((await power(true)).status, 200)
  assert.deepEqual(f.lamps, expected)
  assert.equal(f.device.state.bri, 79)
  assert.equal((await apply({ ...custom, blocks: [yellow, red, gap] })).status, 200)
  assert.equal(f.lamps[0], 'ffcc00')
  assert.equal(
    (
      await apply({
        fx: 80,
        pal: 52,
        colors: ['#ff0000', '#000000', '#000000'],
        bri: 35,
        sx: 50,
        ix: 25,
      })
    ).status,
    200,
  )
  assert.equal(f.device.state.seg[0].frz, false)
  f.device.state.seg[0].frz = true
  assert.equal((await apply(custom)).status, 409)
})
