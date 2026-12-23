import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import {
  effects,
  palettes,
  discoverLibrary,
  effectMetadata,
  paletteColors,
  validLook,
  validVisibility,
} from '../src/catalog.mjs'

const native = {
  fx: 42,
  native: 'Fireworks',
  pal: 6,
  paletteName: 'Party',
  swatches: ['#112233', '#445566'],
  colors: ['#ffffff', '#123456', '#000000'],
  bri: 67,
  sx: 127,
  ix: 192,
  options: { c1: 255, c2: 0, c3: 31, o1: true, o2: false, o3: true },
}
const custom = { ...native, pal: 199, paletteName: 'Custom 199' }
const curated = { fx: 80, pal: 52, bri: 50, sx: 45, ix: 72, colors: native.colors }
const prefs = {
  effects: { '80:Twinklefox': false, '42:Fireworks': true },
  palettes: { '6:Party': true },
}
async function setup(t) {
  const f = await fixture()
  t.after(() => f.close())
  f.device.effects[42] = 'Fireworks'
  f.metadata[42] = ',Frequency,Scale,,,Overlay;!,!;!;12;ix=192,pal=6,on=1,grp=2,c1=255'
  f.device.effects[120] = 'Matrix'
  f.metadata[120] = '!,!;!;!;2f'
  f.device.effects[122] = 'RSVD'
  f.metadata[122] = ''
  f.device.palettes[6] = 'Party'
  f.swatches[6] = f.swatches[199].map((x) => x.slice())
  const api = async (path, value, expected = 200) => {
    const res = await fetch(f.url + '/api/' + path, {
      headers: { 'Content-Type': 'application/json', 'X-PixLlama': 'studio' },
      method: value ? 'POST' : 'GET',
      body: JSON.stringify(value),
    })
    const body = await res.json()
    assert.equal(res.status, expected, JSON.stringify(body).slice(0, 180))
    return body
  }
  const { targetId, count } = await api('controller')
  const apply = (look, status) => api('apply', { look, count, targetId }, status)
  return { ...f, api, apply, targetId, count }
}

test('library discovery keeps the recommended catalog, skips reserved slots and bounds metadata', async (t) => {
  const f = await setup(t)
  assert.equal(effects.length, 23)
  assert.equal(palettes.length, 15)
  const found = await f.api('library')
  assert.equal(found.targetId, f.targetId)
  assert.equal(found.gamma, 2.8)
  assert.ok(!JSON.stringify(found).includes('private-setting'))
  assert.deepEqual(found.paletteStops[199], f.swatches[199])
  assert.deepEqual(found.missingEffects, [])
  assert.deepEqual(found.missingPalettes, [])
  assert.deepEqual(
    found.extraEffects.map((e) => e.id),
    [42, 84, 120],
  )
  const [fire, , matrix] = found.extraEffects
  assert.deepEqual(
    [fire.ix, fire.pal, fire.meta.labels[0], fire.meta.labels[1]],
    [192, 6, '', 'Frequency'],
  )
  assert.deepEqual(fire.meta.defaults, { ix: 192, pal: 6, c1: 255 })
  assert.ok(fire.meta.matrix && !fire.meta.incompatible)
  assert.ok(matrix.meta.audio && matrix.meta.incompatible)
  assert.deepEqual(
    found.extraPalettes.map((p) => [p.name, p.colors]),
    [
      ['Party', native.swatches],
      ['Custom 199', native.swatches],
    ],
  )
  assert.equal(effectMetadata('!,!;;!;pal=11').defaults.pal, 11)
  assert.equal(effectMetadata('x'.repeat(1025)), undefined)
  assert.equal(
    paletteColors([
      [0, 255, 1, 4],
      [255, 255, 2, 256],
    ]),
    undefined,
  )
  assert.equal(paletteColors(['c1', 'c2']), undefined)
  assert.deepEqual(discoverLibrary(f.device, null, new Map()).extraEffects, [])
  f.metadata[42] = '!;!;;2'
  assert.ok((await f.api('library?refresh=1')).extraEffects[0].meta.incompatible)
  assert.equal(f.writes.length, 0)
})

test('visibility is revisioned, scoped to ID and name, and never writes to WLED', async (t) => {
  const f = await setup(t)
  assert.ok(validVisibility(prefs))
  for (const bad of [
    { effects: {}, palettes: [] },
    { effects: { 42: true }, palettes: {} },
    { ...prefs, effects: { '0:Solid': 'true' } },
    { ...prefs, palettes: { '999:Palette': false } },
    { ...prefs, admin: true },
  ])
    await f.api('studio', { action: 'library', library: bad, revision: 0 }, 400)
  const change = { action: 'library', library: prefs, revision: 0 }
  await f.api('studio', change)
  await f.api('studio', change, 409)
  assert.deepEqual((await f.api('studio')).library, prefs)
  assert.equal(f.writes.length, 0)
})

test('new effects and palettes use native slots and validated fields, with no passthrough commands', async (t) => {
  const f = await setup(t)
  for (const look of [
    { ...native, options: { ...native.options, grp: 1 } },
    { ...native, options: { ...native.options, c3: 32 } },
    { ...native, options: { ...native.options, o1: 1 } },
    { ...native, fx: 260 },
    { ...native, ix: -1 },
    { ...native, sx: 256 },
    { ...custom, swatches: undefined },
    { ...custom, swatches: ['#gggggg', '#112233'] },
    { ...native, native: 'RSVD' },
    { ...curated, pal: 6 },
    { ...curated, swatches: native.swatches },
  ])
    assert.equal(validLook(look), false)
  await f.apply({ ...native, ps: 50, pl: 20, grp: 2, on: false })
  assert.deepEqual(f.writes[0], {
    on: true,
    v: true,
    bri: 171,
    tt: 0,
    seg: [
      {
        id: 0,
        fx: 42,
        pal: 6,
        bri: 255,
        on: true,
        sx: 127,
        ix: 192,
        col: [
          [255, 255, 255],
          [18, 52, 86],
          [0, 0, 0],
        ],
        ...native.options,
      },
    ],
  })
  await f.apply({ ...curated, pal: 6, paletteName: 'Party', swatches: native.swatches })
  await f.apply({ ...curated, pal: 199, paletteName: 'Custom 199', swatches: native.swatches })
  f.swatches[199][0][2] = 77
  await f.apply(custom, 409)
  await f.apply({ ...native, native: 'Other' }, 409)
  await f.apply({ ...native, fx: 120, native: 'Matrix' }, 409)
  f.device.palettes[6] = 'Renamed'
  await f.apply(native, 409)
  f.device.palettes[6] = 'Party'
  f.device.info.ver = 'other'
  f.metadata[42] = '!;!;!;2'
  await f.apply(native, 409)
  assert.equal(f.writes.length, 3)
})

test('hidden native designs survive scene and playlist saves, and changed slots fail before the first cue', async (t) => {
  const f = await setup(t)
  const saved = await f.api('studio', { revision: 0, action: 'save', name: 'Fire', look: native })
  const list = {
    name: 'Lights',
    repeats: 1,
    cues: [curated, native, custom].map((look, i) => ({ name: 'Cue ' + i, look, seconds: 6, fade: 0 })),
  }
  const {
    playlists: [stored],
  } = await f.api('studio', { action: 'savePlaylist', revision: 1, list })
  assert.deepEqual(stored.cues, list.cues)
  await f.api('studio', { action: 'library', library: { effects: {}, palettes: {} }, revision: 2 })
  await f.api('apply', {
    sceneId: saved.scenes[0].id,
    revision: 3,
    count: f.count,
    targetId: f.targetId,
  })
  assert.equal(f.writes.at(-1).seg[0].fx, 42)
  const start = { action: 'start', id: stored.id, revision: 3, count: f.count, targetId: f.targetId }
  f.device.effects[42] = 'Different'
  await f.api('show', start, 409)
  assert.equal(f.writes.length, 1)
  f.device.effects[42] = 'Fireworks'
  const run = await f.api('show', start)
  await f.api('show', { action: 'skip', runId: run.runId, step: run.step })
  assert.equal(f.writes.at(-1).seg[0].fx, 42)
  await f.api('show', { action: 'stop', runId: run.runId })
})

test('WLED import includes hidden strip effects with native settings and skips matrix-only presets', async (t) => {
  const f = await setup(t)
  f.presets[10].seg = [{ fx: 42, pal: 6, sx: 167, ix: 98, c3: 9, o1: true, unrecognized: 'private' }]
  f.presets[11].seg = [{ fx: 120, pal: 6 }]
  f.presets[12].seg = [{ fx: 80, pal: 6 }]
  const [copy] = await f.api('imports')
  assert.deepEqual(copy.skipped, ['Sunset'])
  const [first, second] = copy.list.cues.map((c) => c.look)
  assert.deepEqual(
    [first.native, first.sx, first.ix, first.options.c3, first.options.o1],
    ['Fireworks', 167, 98, 9, true],
  )
  assert.equal(second.paletteName, 'Party')
  assert.deepEqual(second.swatches, native.swatches)
  assert.ok(!JSON.stringify(copy).includes('private'))
  await f.api('studio', { action: 'savePlaylist', list: copy.list, revision: 0 })
  assert.equal(f.writes.length, 0)
})
