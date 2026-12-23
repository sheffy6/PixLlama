import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { effectBytes, effects, nativeOptions } from '../src/catalog.mjs'
import { segment, render } from '../public/assets/wled/worker.js'
import index from '../src/preview-index.json' with { type: 'json' }

const read = (name) => readFileSync(new URL('../public/assets/wled/' + name, import.meta.url))
const wasm = await WebAssembly.compile(read('effects.wasm'))
const config = {
  count: 257,
  fx: 37,
  pal: 0,
  colors: [0x112233, 0x884411, 0],
  sx: 128,
  ix: 128,
  options: nativeOptions({}),
}
const sha = (name) => createHash('sha256').update(read(name)).digest('hex')

test('the reviewed binary, matching source, notices and capability index travel together', () => {
  assert.equal(sha('effects.wasm'), 'fd00729dca7e735bc94132ef3a69c5ab1d2ed0d306959bed1423fe29c729aa44')
  assert.equal(sha('source.tgz'), 'c5a8657e45071e6a7a94e961df7df5c14d52604ad0ff4731ecde4e47815e4665')
  for (const file of [
    'LICENSE.txt',
    'NOTICE.txt',
    'GPL-2.0.txt',
    'FDL-1.2.txt',
    'palettes.tsv',
    'worker.js',
    'source.tgz',
  ]) {
    assert.ok(read(file).length > 500)
    assert.ok(read('about.html').includes(file))
  }
  assert.deepEqual(
    WebAssembly.Module.imports(wasm)
      .map((i) => i.module + '.' + i.name)
      .sort(),
    ['env.js_log10', 'env.js_pow'],
  )
  execFileSync(process.execPath, ['engine/index.mjs', '--check'])
  assert.equal(Object.keys(index.names).length, 160)
  assert.equal(index.audio.length, 28)
  for (const e of effects) assert.equal(index.names[e.id], e.name)
  for (const id of [53, 77, 122, 219]) assert.equal(index.names[id], undefined)
})

test('every supported strip effect runs in the actual engine, including audio and particle modes', () => {
  for (const key of Object.keys(index.names)) {
    const fx = Number(key)
    const x = segment(wasm, { ...config, fx, pal: 11 })
    for (const t of [0, 23, 1450, 1812345]) {
      const rgb = x.render(t)
      assert.equal(rgb.length, 3 * config.count, index.names[key])
    }
  }
  for (const count of [1, 1024])
    assert.equal(segment(wasm, { ...config, count }).render(500).length, 3 * count)
  for (const count of [0, 1025, NaN, 3.5]) assert.throws(() => segment(wasm, { ...config, count }))
})

test('raw parameters and pattern widths match the controller, including exact RGB bytes', () => {
  assert.deepEqual(effectBytes({ fx: 37, sx: 50, ix: 100 }), { sx: 128, ix: 255 })
  assert.deepEqual(effectBytes({ fx: 42, native: 'Fireworks', sx: 255, ix: 13 }), { sx: 255, ix: 13 })
  const options = effectBytes({ fx: 83, sx: 2, ix: 1 })
  assert.deepEqual(options, { sx: 1, ix: 0 })
  const x = segment(wasm, { ...config, fx: 83, ...options })
  assert.deepEqual(
    Array.from(x.render(1000).slice(0, 12)),
    [17, 34, 51, 17, 34, 51, 136, 68, 17, 17, 34, 51],
  )
})

test('Halloween Eyes opens with visible eyes before the long dark interval', () => {
  const x = segment(wasm, { ...config, fx: 82, colors: [0xffeeaa, 0, 0] })
  assert.ok(x.render(1450).some(Boolean))
})

test('a static blink thumbnail can sample a lit frame without changing playback', () => {
  const blink = { ...config, fx: 1, colors: [0xff0000, 0, 0] }
  const x = segment(wasm, blink)
  let ms = 0
  while (ms < 2000 && x.render(ms).some(Boolean)) ms += 23
  assert.ok(ms < 2000)
  assert.ok(render(wasm, { config: blink, ms, id: 22, still: true }).some(Boolean))
  assert.ok(!render(wasm, { config: blink, ms, id: 23 }).some(Boolean))
})

test('preview frames are independent, motion advances and timeline seeks reset state', () => {
  const a = render(wasm, { id: 1, config, ms: 1450 })
  const b = render(wasm, { id: 2, config: { ...config, fx: 0 }, ms: 1450 })
  assert.notDeepEqual(a, b)
  assert.notDeepEqual(render(wasm, { id: 1, ms: 1850 }), a)
  assert.deepEqual(render(wasm, { id: 1, ms: 1450 }), a)
  assert.deepEqual(render(wasm, { id: 2, ms: 2000 }), b)
  assert.throws(() => render(wasm, { id: 1, ms: Infinity }))
})

test('controller gradients, sampled custom colors and gamma are applied, malformed input is rejected', () => {
  const params = { ...config, fx: 65, pal: 199, paletteId: 199 }
  const red = [
    [0, 255, 0, 0],
    [255, 255, 0, 0],
  ]
  const blue = Array.from({ length: 16 }, (_, i) => [i * 16, 0, 0, 255])
  const rgb = (stops) => segment(wasm, { ...params, stops }).render(1500)
  assert.ok(rgb(red).every((b, i) => (i % 3 === 0 ? b > 0 : b === 0)))
  assert.ok(rgb(blue).every((b, i) => (i % 3 === 2 ? b > 0 : b === 0)))
  const gradient = (pos) =>
    rgb([
      [0, 0, 0, 0],
      [pos, 255, 0, 0],
      [255, 0, 0, 0],
    ])
  assert.notDeepEqual(gradient(20), gradient(200))
  for (const stops of [
    [],
    [...red, [0, 0, 0, 0]],
    [
      [0, 1, 2, 3],
      [253, 1, 2, 3],
    ],
    [[0, 1, 2, 999], red[1]],
    Array(33).fill(red[1]),
  ])
    assert.throws(() => rgb(stops))
  const twinkle = { ...config, fx: 81, pal: 11, colors: [0x88ff00, 0xff0000, 0] }
  const frame = (gamma) => segment(wasm, { ...twinkle, gamma }).render(1450)
  assert.notDeepEqual(frame(2.2), frame(2.8))
  const bg = frame(2.8)
  assert.ok(bg.some((r, i) => i % 3 === 0 && r === 95 && !bg[i + 1] && !bg[i + 2]))
})
