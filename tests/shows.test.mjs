import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import fs, { readFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { fixture } from './fixture.mjs'
import { editShows, importShows } from '../shows.mjs'
const look = { fx: 80, pal: 52, sx: 45, ix: 72, bri: 67, colors: ['#ccff00', '#000000', '#ffffff'] }
const custom = { bri: 70, blocks: [1, 2, 3, 4].map((length) => ({ length, color: '#ee1177' })) }
const cue = { name: 'Stars', seconds: 1, fade: 0.6, look }
const list = {
  name: 'Movie night',
  repeats: 1,
  cues: [cue, { ...cue, name: 'Pixels', look: custom }, cue],
}

async function setup(t, options) {
  const f = await fixture(options)
  t.after(() => f.close())
  async function api(path, data, code = 200) {
    const r = await fetch(f.url + '/api/' + path, {
      method: data ? 'POST' : 'GET',
      headers: { 'X-PixLlama': 'studio', 'Content-Type': 'application/json', 'X-Playlist': '1' },
      body: JSON.stringify(data),
    })
    const value = await r.json()
    assert.equal(r.status, code, JSON.stringify(value).slice(0, 200))
    return value
  }
  const { count, targetId } = await api('controller')
  const save = (list, revision = 0, code) =>
    api('studio', { action: 'savePlaylist', list, revision }, code)
  const start = (id, revision = 1, code) =>
    api('show', { action: 'start', id, revision, count, targetId }, code)
  return { ...f, api, save, start }
}

test('a concurrent playlist write sees a busy studio, then a stale revision after commit', async (t) => {
  const f = await setup(t)
  const before = await f.save(list)
  const [original] = before.playlists
  const remove = { action: 'deletePlaylist', id: original.id, revision: 1 }
  const error = 'Changes were saved on another device. Refresh and try again.'
  // Hold the actual commit boundary. Both requests use the same revision.
  const committing = Promise.withResolvers()
  const release = Promise.withResolvers()
  const rename = fs.rename
  const gate = t.mock.method(fs, 'rename', async (from, to) => {
    if (to === f.dataDir + '/studio.json') {
      committing.resolve()
      await release.promise
    }
    return rename(from, to)
  })
  syncBuiltinESMExports()
  const edit = { ...original, name: 'Winner' }
  const saving = f.save(edit, 1)
  try {
    await Promise.race([committing.promise, saving])
    assert.deepEqual(await f.api('studio', remove, 409), { error, code: 'STUDIO_BUSY' })
    assert.deepEqual(await f.api('studio'), before)
    assert.deepEqual(JSON.parse(await readFile(f.dataDir + '/studio.json')), before)
  } finally {
    release.resolve()
    gate.mock.restore()
    syncBuiltinESMExports()
  }
  const after = await saving
  assert.deepEqual(after, { ...before, revision: 2, playlists: [edit] })
  const stale = { error, code: 'STALE_REVISION' }
  assert.deepEqual(await f.api('studio', remove, 409), stale)
  assert.deepEqual(await f.save(original, 1, 409), stale)
  assert.deepEqual(await f.save(list, 1, 409), stale)
  assert.deepEqual(JSON.parse(await readFile(f.dataDir + '/studio.json')), after)
  assert.deepEqual(f.writes, [])
})

test('unrelated edits survive a retry and deleted playlists cannot be resurrected by ID', async (t) => {
  const f = await setup(t)
  const [original] = (await f.save(list)).playlists
  const scene = { action: 'save', name: 'Roof', look, revision: 1 }
  const remote = await f.api('studio', scene)
  const draft = { ...original, repeats: 4 }
  assert.equal((await f.save(draft, 1, 409)).code, 'STALE_REVISION')
  assert.deepEqual(await f.api('studio'), remote)
  const saved = await f.save(draft, remote.revision)
  assert.deepEqual(saved, { ...remote, revision: 3, playlists: [draft] })
  const remove = { action: 'deletePlaylist', id: original.id, revision: 3 }
  const deleted = await f.api('studio', remove)
  assert.deepEqual(deleted, { ...saved, revision: 4, playlists: [] })
  const missing = { code: 'PLAYLIST_NOT_FOUND', error: 'Playlist unavailable.' }
  assert.deepEqual(await f.save(draft, 4, 404), missing)
  assert.deepEqual(await f.api('studio', { ...remove, revision: 4 }, 404), missing)
  assert.deepEqual(JSON.parse(await readFile(f.dataDir + '/studio.json')), deleted)
  const { id, ...copy } = draft
  const restored = await f.save(copy, 4)
  const newId = restored.playlists[0].id
  assert.notEqual(newId, id)
  assert.deepEqual(restored, { ...deleted, revision: 5, playlists: [{ ...draft, id: newId }] })
  assert.deepEqual(JSON.parse(await readFile(f.dataDir + '/studio.json')), restored)
  assert.deepEqual(f.writes, [])
})

test('playlist validation rejects empty, malformed and unbounded designs and strips extra data', () => {
  const save = (edits) => editShows([], { list: { ...list, ...edits } })
  for (const edit of [
    { repeats: -1 },
    { name: ' ' },
    { cues: [] },
    { cues: [null] },
    { cues: Array(33).fill(cue) },
    { id: 'fake' },
  ])
    assert.throws(() => save(edit))
  for (const edit of [
    { seconds: 0 },
    { seconds: 1.01 },
    { seconds: 3601 },
    { fade: -1 },
    { fade: 1.1 },
    { look: { fx: 0 } },
    { look: { ...custom, blocks: [] } },
  ])
    assert.throws(() => save({ cues: [{ ...cue, ...edit }] }))
  const [saved] = save({ cues: [{ ...cue, look: { ...look, ps: 123 }, unexpected: true }] })
  assert.deepEqual(saved.cues, [cue])
})
test('WLED import is read-only, handles deciseconds, skips unsupported commands and reveals no raw config', async (t) => {
  const f = await setup(t)
  Object.assign(f.presets[42].playlist, { transition: [5, 15], repeat: 3, ps: [10, 11, 12, 13, 14, 15] })
  f.presets[13] = { n: 'Macro', win: 'SECRET' }
  f.presets[14] = { n: 'Nested', playlist: { ps: [10] } }
  f.presets[15] = { n: 'Extra', seg: [{ fx: 0 }, { fx: 0 }] }
  const imported = await f.api('imports')
  const { list: copy, skipped } = imported.find((i) => i.source === 42)
  assert.deepEqual(
    copy.cues.map((c) => [c.seconds, c.fade]),
    [
      [10, 0.5],
      [15, 1.5],
      [15, 1.5],
    ],
  )
  assert.equal(copy.cues[0].look.colors[0], '#0a45ff')
  assert.equal(copy.cues[1].look.pal, 13)
  assert.equal(copy.repeats, 3)
  assert.deepEqual(skipped, ['Macro', 'Nested', 'Extra'])
  assert.ok(!JSON.stringify(imported).includes('SECRET'))
  assert.equal(importShows({ 5: { playlist: { ps: [null, 42] } } })[0].list.cues.length, 0)
  const saved = await f.save(copy)
  const id = saved.playlists[0].id
  await f.save(list, 0, 409)
  const changed = await f.save({ ...list, id }, 1)
  assert.deepEqual(JSON.parse(await readFile(f.dataDir + '/studio.json')), changed)
  await f.start(id, 1, 409)
  assert.deepEqual((await f.api('studio', { action: 'deletePlaylist', revision: 2, id })).playlists, [])
  assert.equal(f.writes.length, 0)
})
test('the 32-step import limit counts inspected steps, including unsupported ones', () => {
  const [copy] = importShows({
    1: { n: 'Supported', seg: [{ fx: 0 }] },
    2: { n: 'Unsupported', seg: [{ fx: 999 }] },
    3: { n: 'Outside limit', seg: [{ fx: 0 }] },
    42: { playlist: { ps: [2, ...Array(31).fill(1), 3] } },
  })
  assert.equal(copy.list.cues.length, 31)
  assert.ok(copy.list.cues.every((cue) => cue.name === 'Supported'))
  assert.deepEqual(copy.skipped, ['Unsupported'])
  assert.ok(copy.notes.includes('Only the first 32 steps were checked for supported scenes.'))
})
test('server advances native and pixel cues, preserves WLED override and finishes without an open tab', async (t) => {
  const f = await setup(t, { playlist: true })
  const { id } = (await f.save(list)).playlists[0]
  await f.start(id)
  assert.equal(f.writes[0].tt, 6)
  assert.equal(f.device.state.pl, -1)
  await delay(1250)
  assert.equal((await f.api('show')).scene, 'Pixels')
  assert.ok(f.writes.some((w) => w.seg[0].i))
  await delay(1900)
  assert.deepEqual(await f.api('show'), { error: '' })
  assert.equal(f.device.state.seg[0].frz, false)
  assert.equal(f.writes.at(-1).tt, 6)
  await f.api('playlist', { id: 42, action: 'resume' })
  assert.equal(f.device.state.pl, 42)
})
test('loop stops when power, the native playlist, or the lighting state changes', async (t) => {
  const f = await setup(t, { playlist: true })
  const { id } = (await f.save({ ...list, repeats: 0, cues: [cue] })).playlists[0]
  await f.start(id)
  await delay(1150)
  assert.equal((await f.api('show')).cycle, 2)
  f.device.state.pl = 42
  await delay(1050)
  assert.match((await f.api('show')).error, /outside/)
  assert.equal(f.writes.length, 2)
  await f.start(id)
  await f.api('power', { on: false })
  await delay(1100)
  assert.equal(f.writes.length, 4)
  assert.equal(f.device.state.on, false)
})
test('preflight checks every scene before writing and stop cancels a queued first step', async (t) => {
  let resolve, started
  const gate = new Promise((r) => {
    resolve = r
  })
  const waiting = new Promise((r) => {
    started = r
  })
  const f = await setup(t, {
    beforeReadReply: async (n) => {
      if (n === 3) {
        started()
        await gate
      }
    },
  })
  const huge = { ...custom, blocks: [{ length: 301, color: '#ffffff' }] }
  const { id } = (await f.save({ ...list, cues: [cue, { ...cue, look: huge }] })).playlists[0]
  await f.start(id, 1, 409)
  assert.equal(f.writes.length, 0)
  await f.save({ ...list, id }, 1)
  const starting = f.start(id, 2, 409)
  await waiting
  await f.api('show', { action: 'stop' })
  resolve()
  await starting
  assert.equal(f.writes.length, 0)
})
test('overlapping presets import the base layer only, with palette checks before playback', async (t) => {
  const f = await setup(t)
  const segment = { start: 0, stop: 300, fx: 97, pal: 199 }
  f.presets[10].seg = [segment, { ...segment, fx: 11, pal: 0 }]
  f.presets[11].seg[0].stop = 420
  const [copy] = await f.api('imports')
  assert.equal(copy.list.cues.length, 3)
  assert.match(copy.notes.join(' '), /first layer/)
  assert.match(copy.notes.join(' '), /trimmed/)
  const { look } = copy.list.cues[0]
  assert.deepEqual(look.swatches, ['#112233', '#445566'])
  await f.api('apply', { count: 300, look }, 400)
  const { id } = (await f.save(copy.list)).playlists[0]
  f.swatches[199][0][1] = 18
  await f.start(id, 1, 409)
  assert.equal(f.writes.length, 0)
  f.swatches[199][0][1] = 17
  await f.start(id)
  assert.equal(f.writes[0].seg[0].fx, 97)
  assert.equal(f.writes[0].seg[0].pal, 199)
  assert.equal(f.writes[0].seg.length, 1)
  await f.api('show', { action: 'stop' })
})
test('saving for next play leaves the current run, its timer and its repeats alone', async (t) => {
  const f = await setup(t)
  const original = { ...list, repeats: 0, cues: [{ ...cue, seconds: 50 }] }
  const { id } = (await f.save(original)).playlists[0]
  const first = await f.start(id)
  const edited = { ...list, id, name: 'New show', cues: [{ ...cue, seconds: 25, name: 'New cue' }] }
  const save = { revision: 1, action: 'savePlaylist', list: edited, forRun: first.runId }
  for (const forRun of ['stale', undefined])
    assert.deepEqual(await f.api('studio', { ...save, forRun }, 409), {
      code: 'PLAYBACK_CHANGED',
      error: 'Playback changed. Check the current playlist and save again for next play.',
    })
  assert.equal((await f.api('studio')).revision, 1)
  assert.deepEqual(await f.api('show'), first)
  const next = await f.api('studio', save)
  assert.equal(next.revision, 2)
  assert.deepEqual(next.playlists, [edited])
  assert.equal(f.writes.length, 1)
  const current = await f.api('show')
  assert.deepEqual(current, { ...first, savedChanges: true })
  const again = await f.api('show', { action: 'skip', runId: first.runId, step: first.step })
  assert.equal(again.scene, cue.name)
  assert.equal(again.cycle, 2)
  assert.equal(again.seconds, 50)
  const paused = await f.api('show', { action: 'pause', runId: again.runId, step: again.step })
  const saved = await f.api('studio', { ...save, revision: 2, list: { ...edited, name: 'Later' } })
  assert.deepEqual(await f.api('show?timing=1'), paused)
  assert.deepEqual(
    await f.api('studio', { action: 'deletePlaylist', id, revision: 3, forRun: first.runId }, 409),
    { code: 'PLAYLIST_ACTIVE', error: 'Stop this playlist before deleting it.' },
  )
  assert.deepEqual(JSON.parse(await readFile(f.dataDir + '/studio.json')), saved)
  assert.equal(f.writes.length, 2)
  await f.api('show', { action: 'stop', runId: first.runId })
  const restarted = await f.start(id, saved.revision)
  assert.equal(restarted.name, 'Later')
  assert.equal(restarted.scene, 'New cue')
  assert.equal(restarted.seconds, 25)
  assert.equal(restarted.savedChanges, undefined)
  await f.api('studio', { ...save, revision: saved.revision }, 409)
})

test('paired clients cannot overwrite an active playlist or stop a newer session with stale controls', async (t) => {
  const f = await setup(t)
  const { id } = (await f.save(list)).playlists[0]
  const first = await f.start(id)
  await f.save({ ...list, id }, 1, 409)
  await f.api('studio', { revision: 1, action: 'deletePlaylist', id }, 409)
  await f.start(id, 1, 409)
  await f.api('show', { action: 'stop', runId: first.runId })
  const second = await f.start(id)
  await f.api('show', { action: 'stop', runId: first.runId }, 409)
  assert.equal((await f.api('show')).runId, second.runId)
  await f.api('apply', { look, count: 300 })
  assert.equal((await f.api('show')).id, undefined)
  assert.equal(f.writes.length, 4)
  assert.deepEqual(
    f.writes.map((w) => w.on),
    [true, false, true, true],
  )
})

test('Stop powers off a pixel playlist once, preserving the custom pattern for power on', async (t) => {
  const f = await setup(t)
  const { id } = (await f.save({ ...list, repeats: 0, cues: [{ ...cue, look: custom }] })).playlists[0]
  const { runId } = await f.start(id)
  const lamps = [...f.lamps]
  await f.api('show', { action: 'stop', runId })
  await f.api('show', { action: 'stop', runId })
  assert.equal(f.device.state.on, false)
  assert.equal(f.writes.filter((w) => w.on === false).length, 1)
  await f.api('power', { on: true })
  assert.deepEqual(f.lamps, lamps)
  assert.equal(f.device.state.on, true)
  assert.equal(f.device.state.seg[0].frz, true)
})

test('Stop never powers off a newer external look, a resumed WLED playlist or an idle studio', async (t) => {
  const f = await setup(t, { playlist: true })
  const { id } = (await f.save(list)).playlists[0]
  for (const change of [() => (f.device.state.seg[0].fx = 0), () => (f.device.state.pl = 42)]) {
    const { runId } = await f.start(id)
    change()
    const { error } = await f.api('show', { action: 'stop', runId }, 409)
    assert.match(error, /outside/)
    assert.equal((await f.api('show')).id, undefined)
    await f.api('show', { action: 'stop', runId })
    assert.equal(f.device.state.on, true)
  }
  assert.equal(f.writes.length, 2)
})

test('Stop is serialized behind an in-flight cue, even before the first reply', async (t) => {
  const gate = Promise.withResolvers()
  const sent = Promise.withResolvers()
  const f = await setup(t, {
    beforeWriteReply: async (n) => {
      if (n === 1) {
        sent.resolve()
        await gate.promise
      }
    },
  })
  const { id } = (await f.save(list)).playlists[0]
  const starting = f.start(id, 1, 409)
  await sent.promise
  const { runId } = await f.api('show')
  const stopping = f.api('show', { action: 'stop', runId })
  try {
    for (let i = 0; i < 40; i++) {
      if ((await f.api('show')).stopping) break
      await delay(5)
    }
    assert.equal((await f.api('show')).stopping, true)
    assert.equal(f.writes.length, 1)
  } finally {
    gate.resolve()
  }
  await Promise.all([starting, stopping])
  assert.deepEqual(
    f.writes.map((w) => w.on),
    [true, false],
  )
})

test('an unconfirmed power-off reports the failure and leaves no timer running', async (t) => {
  const f = await setup(t, { ignoresOff: true })
  const { id } = (await f.save(list)).playlists[0]
  const { runId } = await f.start(id)
  assert.match((await f.api('show', { action: 'stop', runId }, 502)).error, /power/i)
  await delay(1100)
  assert.equal(f.writes.length, 2)
  assert.equal(f.device.state.on, true)
  assert.match((await f.api('show')).error, /Lights may still be on/)
})

test('layout and effect changes outside a run prevent power-off', async (t) => {
  const f = await setup(t)
  const { id } = (await f.save(list)).playlists[0]
  for (const [key, value] of Object.entries({
    mi: true,
    of: 1,
    grp: 2,
    spc: 4,
    o1: true,
    c1: 128,
    cct: 81,
  })) {
    const { runId } = await f.start(id)
    const seg = f.device.state.seg[0],
      old = seg[key]
    seg[key] = value
    await f.api('show', { action: 'stop', runId }, 409)
    assert.ok(f.device.state.on, key)
    seg[key] = old
  }
})
test('the first cue must confirm effect settings and RGB colors before claiming control', async (t) => {
  let mismatch = true
  const f = await setup(t, {
    beforeWriteReply: async () => {
      if (mismatch) f.device.state.seg[0].col[0] = [192, 0, 0]
      else f.device.state.seg[0].sx = 0
    },
  })
  const { id } = (await f.save(list)).playlists[0]
  await f.start(id, 1, 502)
  mismatch = false
  await f.start(id, 1, 502)
  await f.api('show', { action: 'stop' })
  assert.ok(f.device.state.on)
})
for (const held of ['stop', 'poll'])
  test('a delayed ' + held + ' cannot displace newer controller state', async (t) => {
    const gate = Promise.withResolvers(),
      waiting = Promise.withResolvers()
    let hold = false
    const f = await setup(t, {
      beforeReadReply: async () => {
        if (hold) {
          hold = false
          waiting.resolve()
          await gate.promise
        }
      },
    })
    const { id } = (await f.save(list)).playlists[0]
    const { runId } = await f.start(id)
    const stop = (code) => f.api('show', { action: 'stop', runId }, code)
    hold = true
    const stale = held === 'poll' ? f.api('controller') : stop(409)
    await waiting.promise
    try {
      if (held === 'poll') await stop(200)
      else f.device.state.seg[0].fx = 0
      const latest = await f.api('controller')
      assert.equal(latest.on, held === 'stop')
    } finally {
      gate.resolve()
    }
    await stale
    assert.equal(f.device.state.on, held === 'stop')
  })

test('Home pauses the server clock, skips while paused, rejects stale commands and resumes', async (t) => {
  const f = await setup(t)
  const { targetId } = await f.api('controller')
  const id = (await f.save(list)).playlists[0].id
  const { runId, step } = await f.start(id)
  const control = (action, step, code) => f.api('show', { action, runId, step }, code)
  const paused = await control('pause', step)
  assert.equal(paused.next, 'Pixels')
  assert.equal(paused.paused, true)
  assert.ok(paused.remainingMs > 0 && paused.remainingMs <= 1000)
  await delay(1060)
  assert.deepEqual(await f.api('show?timing=1'), paused)
  await control('skip', step, 409)
  await f.api('brightness', { targetId, runId, step, percent: 22 }, 409)
  await f.api('brightness', { targetId, percent: 22 }, 409)
  assert.equal(f.writes.length, 1)
  const second = await control('skip', paused.step)
  assert.equal(second.paused, true)
  assert.equal(second.index, 1)
  assert.equal(second.next, 'Stars')
  const before = f.writes.length
  await control('skip', paused.step, 409)
  assert.equal(f.writes.length, before)
  await f.api('brightness', { targetId, runId, step: second.step, percent: 22 })
  assert.equal(f.device.state.bri, 56)
  const resumed = await control('resume', second.step)
  assert.equal(resumed.paused, false)
  assert.ok(resumed.remainingMs <= second.remainingMs)
  await delay(1150)
  const last = await f.api('show?timing=1')
  assert.equal(last.index, 2)
  assert.equal(last.next, undefined)
  assert.equal(f.device.state.bri, 171)
  await control('skip', last.step, 409)
  assert.ok((await control('stop')).offConfirmed)
})

test('Home refuses a resumed playlist or brightness change after an outside takeover', async (t) => {
  const f = await setup(t)
  const { targetId } = await f.api('controller')
  const id = (await f.save(list)).playlists[0].id
  for (const action of ['resume', 'brightness']) {
    const start = await f.start(id)
    const { runId, step } = await f.api('show', {
      action: 'pause',
      runId: start.runId,
      step: start.step,
    })
    f.device.state.seg[0].fx = 9
    const before = f.writes.length
    if (action === 'resume') await f.api('show', { action, runId, step }, 409)
    else await f.api('brightness', { percent: 21, targetId, runId, step }, 409)
    assert.equal(f.writes.length, before)
    const status = await f.api('show')
    assert.match(status.error, /outside/)
    assert.ok(!status.runId)
  }
})

test('scene updates preserve the selected ID, other scenes and playlist snapshots', async (t) => {
  const f = await setup(t)
  const create = { action: 'save', name: 'Roof', look: custom }
  const {
    scenes: [original],
  } = await f.api('studio', { ...create, revision: 0 })
  const {
    scenes: [other],
  } = await f.api('studio', { ...create, revision: 1 })
  const before = await f.save(list, 2)
  const update = {
    action: 'updateScene',
    id: original.id,
    name: '  New roof  ',
    revision: 3,
    look: { ...custom, bri: 29 },
  }
  await f.api('studio', { ...update, id: 'missing' }, 404)
  await f.api('studio', { ...update, name: ' ' }, 400)
  await f.api('studio', { ...update, look: { ...custom, blocks: [] } }, 400)
  const after = await f.api('studio', update)
  assert.deepEqual(after.scenes, [other, { id: original.id, name: 'New roof', look: update.look }])
  assert.deepEqual(after.playlists, before.playlists)
  await f.api('studio', update, 409)
  assert.deepEqual(JSON.parse(await readFile(f.dataDir + '/studio.json')), after)
  assert.equal(f.writes.length, 0)
  const { count, targetId } = await f.api('controller')
  const play = { count, targetId, sceneId: original.id, quick: true, revision: after.revision }
  await f.api('apply', play)
  assert.equal((await f.api('controller')).scene, 'New roof')
  assert.equal(f.device.state.bri, Math.round((29 * 255) / 100))
  const writes = f.writes.length
  await f.api('studio', { ...update, name: 'Next', look: custom, revision: after.revision })
  assert.equal((await f.api('controller')).scene, undefined)
  assert.equal(f.writes.length, writes)
})

test('quick picks use the saved scene and reject stale data and takeover of a running show', async (t) => {
  const f = await setup(t)
  const { count, targetId } = await f.api('controller')
  const { revision, scenes } = await f.api('studio', {
    action: 'save',
    name: 'Lights',
    look,
    revision: 0,
  })
  const request = { count, targetId, revision, sceneId: scenes[0].id, look: custom, quick: true }
  await f.api('apply', { ...request, revision: 0 }, 409)
  await f.api('apply', { ...request, sceneId: 'missing' }, 400)
  for (const percent of [-1, 0, 101, 1.1, '55']) await f.api('brightness', { percent, targetId }, 400)
  assert.equal(f.writes.length, 0)
  await f.api('apply', request)
  assert.equal(f.device.state.seg[0].fx, 80)
  assert.equal((await f.api('controller')).scene, 'Lights')
  await f.api('brightness', { percent: 45, targetId })
  assert.equal((await f.api('controller')).scene, 'Lights')
  f.device.state.seg[0].fx = 0
  f.peek.notify()
  await delay(350)
  assert.equal((await f.api('controller')).scene, undefined)
  const saved = await f.save(list, revision)
  const run = await f.start(saved.playlists[0].id, saved.revision)
  await f.api('apply', { ...request, revision: saved.revision }, 409)
  assert.equal((await f.api('show')).runId, run.runId)
  await f.api('show', { action: 'stop', runId: run.runId })
})

test('rejected manual designs preserve playback, including paused runs and queued steps', async (t) => {
  const f = await setup(t)
  const { id } = (await f.save({ ...list, repeats: 0, cues: [{ ...cue, seconds: 60 }, cue] }))
    .playlists[0]
  const run = await f.start(id)
  const tooBig = { ...custom, blocks: [{ length: 340, color: '#ffffff' }] }
  for (const paused of [false, true]) {
    const state = paused
      ? await f.api('show', { action: 'pause', runId: run.runId, step: run.step })
      : run
    await f.api('apply', { look: tooBig, count: 300 }, 409)
    await f.api('apply', { look, count: 299 }, 409)
    const seg = f.device.state.seg[0]
    const group = seg.grp
    seg.grp = 3
    await f.api('apply', { look, count: 300 }, 409)
    seg.grp = group
    const active = await f.api('show?timing=1')
    assert.equal(active.runId, run.runId)
    assert.equal(active.step, state.step)
    assert.equal(active.paused, paused)
    assert.equal(f.writes.length, 1)
    if (paused) {
      const skipped = await f.api('show', { action: 'skip', runId: run.runId, step: state.step })
      assert.equal(skipped.index, 1)
      assert.equal(skipped.paused, true)
    }
  }
})

test('a delayed apply cannot take over a playlist started during preflight', async (t) => {
  const waiting = Promise.withResolvers()
  const gate = Promise.withResolvers()
  const f = await setup(t, {
    beforeReadReply: async (n) => {
      if (n === 2) {
        waiting.resolve()
        await gate.promise
      }
    },
  })
  const { id } = (await f.save(list)).playlists[0]
  const applying = f.api('apply', { look, count: 300 }, 409)
  await waiting.promise
  const playing = f.start(id)
  try {
    for (let i = 0; i < 30 && !(await f.api('show')).id; i++) await delay(10)
    assert.equal((await f.api('show')).id, id)
  } finally {
    gate.resolve()
  }
  await applying
  assert.equal((await playing).id, id)
  assert.equal(f.writes.length, 1)
})

test('a failed controller confirmation after takeover reports the stopped playlist', async (t) => {
  const f = await setup(t, {
    beforeWriteReply(n) {
      if (n === 2) f.device.state.on = false
    },
  })
  const { id } = (await f.save(list)).playlists[0]
  await f.start(id)
  const result = await f.api('apply', { look, count: 300 }, 502)
  assert.match(result.error, /Playlist stopped.*did not confirm/)
  assert.equal(f.writes.length, 2)
  assert.equal((await f.api('show')).id, undefined)
})

test('switch preflights every cue and hands off from playing or paused without powering off', async (t) => {
  const f = await setup(t)
  const { targetId, count } = await f.api('controller')
  const saved = { ...list, repeats: 0, cues: [{ ...cue, seconds: 60 }] }
  const [a] = (await f.save(saved)).playlists
  const [b] = (await f.save({ ...saved, name: 'Other', cues: [{ ...saved.cues[0], look: custom }] }, 1))
    .playlists
  const tooBig = { ...custom, blocks: [{ length: 340, color: '#abcdef' }] }
  const [bad] = (await f.save({ ...list, cues: [cue, { ...cue, look: tooBig }] }, 2)).playlists
  const change = ({ runId, step }, id, code = 200) =>
    f.api('show', { action: 'switch', runId, step, id, revision: 3, count, targetId }, code)
  const first = await f.start(a.id, 3)
  await change(first, bad.id, 409)
  assert.deepEqual(await f.api('show'), first)
  assert.equal(f.writes.length, 1)
  const second = await change(first, b.id)
  assert.equal(second.id, b.id)
  const paused = await f.api('show', { action: 'pause', runId: second.runId, step: second.step })
  const n = f.writes.length
  await change(first, a.id, 409)
  await change(second, a.id, 409)
  await change(paused, bad.id, 409)
  assert.deepEqual(await f.api('show?timing=1'), paused)
  assert.equal(f.writes.length, n)
  const third = await change(paused, a.id)
  assert.equal(third.paused, false)
  assert.notEqual(third.runId, first.runId)
  assert.ok(f.writes.every((w) => w.on !== false))
  assert.equal(f.writes.length, n + 1)
})

test('a stop during switch preflight cancels the incoming playlist', async (t) => {
  const waiting = Promise.withResolvers(),
    gate = Promise.withResolvers()
  let block = false
  const f = await setup(t, {
    beforeReadReply: async () => {
      if (block) {
        waiting.resolve()
        await gate.promise
      }
    },
  })
  const { count, targetId } = await f.api('controller')
  const [a] = (await f.save({ ...list, cues: [{ ...cue, seconds: 60 }] })).playlists
  const [b] = (await f.save(list, 1)).playlists
  const { runId, step } = await f.start(a.id, 2)
  block = true
  const changing = f.api(
    'show',
    { action: 'switch', runId, step, id: b.id, count, targetId, revision: 2 },
    409,
  )
  await waiting.promise
  const stopping = f.api('show', { action: 'stop', runId })
  try {
    for (let n = 0; n < 30 && !(await f.api('show')).stopping; n++) await delay(10)
    assert.ok((await f.api('show')).stopping)
  } finally {
    gate.resolve()
  }
  await changing
  assert.ok((await stopping).offConfirmed)
  assert.equal(f.writes.length, 2)
  assert.equal(f.device.state.on, false)
})
