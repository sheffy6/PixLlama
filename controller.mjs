import { nativeState } from './src/catalog.mjs'
import { pixels, repeatSize, validPattern } from './src/pattern.mjs'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { playing, playlists, savedId } from './playlists.mjs'

const reject = (message, status = 409) => {
  throw Object.assign(new Error(message), { status })
}

// A static pixel pattern freezes the existing WLED segment. Only release a
// freeze we recognize from a previous PixLlama write to the same controller.
function signature(d, seg = d.state.seg[0]) {
  return JSON.stringify([
    d.info.mac,
    d.info.ver,
    d.info.leds.count,
    seg.id,
    seg.start,
    seg.stop,
    seg.fx,
    seg.pal,
    seg.col,
    seg.rev,
    seg.sx,
    seg.ix,
  ])
}

export async function lightOutput({
  dataDir,
  wled,
  read,
  checkedRead = read,
  fetchPresets,
  fetchPalettes,
  getMetadata,
}) {
  const lists = await playlists({ dataDir, fetchPresets })
  const file = resolve(dataDir, 'pixel-state.json')
  let manual = null
  // A saved scene's name is useful only while its confirmed segment still matches.
  let scene
  function sceneKey(d, seg) {
    return runState({ ...d, state: { ...d.state, bri: 0 } }, seg)
  }
  function identifyScene(d) {
    if (!scene) return
    if (!d.info.live && !playing(d.state) && d.state.seg.length === 1 && scene.key === sceneKey(d))
      return d.state.on ? scene : undefined
    scene = undefined
  }
  try {
    manual = JSON.parse(await readFile(file, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  async function remember(next) {
    if (next === null && !manual) return
    manual = next
    await writeFile(file + '.tmp', JSON.stringify(next), { mode: 0o600 })
    await rename(file + '.tmp', file)
  }
  function matches(d) {
    return (
      !!manual &&
      d.state.seg.length === 1 &&
      manual.signature === signature(d) &&
      validPattern(manual.look)
    )
  }
  function owns(d) {
    return matches(d) && !!d.state.seg[0].frz
  }
  function verify(state, bri, id) {
    const segment = state.seg?.find((s) => s.id === id)
    if (!state.on || state.bri !== bri || !segment?.on)
      reject('WLED did not confirm the brightness or power. Check the controller.', 502)
    return segment
  }
  function checkPlaylist(d) {
    if (playing(d.state) && (!savedId(d.state.pl) || !d.info.mac))
      reject('Save or stop this playlist in WLED first so it can be resumed.')
  }
  function stopped(d, state) {
    if (playing(state) || (playing(d.state) && state.pl !== -1))
      reject('WLED still has a playlist running. Check Now playing.', 502)
  }
  function applied(d, effect, seg) {
    const playlist = lists.describe({ ...d, state: { ...d.state, pl: -1 } })
    return { ok: true, on: true, effect, reverse: !!seg.rev, ...(playlist && { playlist }) }
  }
  function runState(d, seg = d.state.seg[0]) {
    return JSON.stringify([
      signature(d, seg),
      d.state.bri,
      seg.on,
      seg.frz,
      seg.bri,
      seg.grp,
      seg.spc,
      seg.of,
      seg.mi,
      seg.o1,
      seg.o2,
      seg.o3,
      seg.c1,
      seg.c2,
      seg.c3,
      seg.cct,
      seg.m12,
      seg.si,
      seg.set,
    ])
  }
  function checkRun(d, run) {
    if (
      !run.last ||
      !d.state.on ||
      playing(d.state) ||
      d.info.live ||
      d.state.seg.length !== 1 ||
      run.last !== runState(d)
    )
      throw Object.assign(new Error('The lights changed outside this playlist. Playback stopped.'), {
        status: 409,
        code: 'RUN_CHANGED',
      })
  }
  async function apply(look, count, d, run, check, sceneId, metadata, beforeWrite) {
    if (d.info?.leds?.count !== count) reject('LED count changed. Refresh before applying.')
    if (look.blocks && repeatSize(look.blocks) > count)
      reject('Shorten the pattern so at least one full repeat fits on the lights.')
    if (run?.last) checkRun(d, run)
    let command
    try {
      if (run && !run.last) {
        // Fail before the first write if any later cue cannot be played.
        for (const cue of run.list.cues) {
          if (cue.look.blocks && repeatSize(cue.look.blocks) > count)
            throw new Error('Shorten “' + cue.name + '” to fit the connected lights.')
          nativeState(cue.look, d, owns(d), true, metadata)
        }
      }
      command = nativeState(look, d, owns(d), !!run, metadata)
    } catch (e) {
      reject(e.message)
    }
    checkPlaylist(d)
    // Check the previous owner against the same fresh read used for preflight.
    // A direct manual look can also track output without being a playlist cue.
    const tracker = beforeWrite?.((prior) => checkRun(d, prior)) ?? run
    if (command) {
      if (run) command.tt = Math.round(10 * run.list.cues[run.index].fade)
      const desired = command.seg[0]
      const result = await wled(command)
      stopped(d, result)
      await lists.capture(d)
      const seg = verify(result, command.bri, desired.id)
      if (
        seg.fx !== desired.fx ||
        seg.pal !== desired.pal ||
        seg.frz ||
        (run &&
          (seg.sx !== desired.sx ||
            seg.ix !== desired.ix ||
            desired.col.some(
              (rgb, i) => rgb.some((n, j) => seg.col?.[i]?.[j] !== n) || !!seg.col?.[i]?.[3],
            )))
      )
        reject('WLED did not confirm these settings. Check the controller.', 502)
      if (tracker) tracker.last = runState({ ...d, state: result }, seg)
      scene = sceneId && { id: sceneId, look, key: sceneKey({ ...d, state: result }) }
      await remember(null)
      return applied(d, d.effects[seg.fx], seg)
    }
    // WLED requires power and brightness to be applied before pixel writes.
    // All chunks use absolute segment offsets; no concurrent calls to the board.
    const bri = Math.round((look.bri * 255) / 100)
    const { id } = d.state.seg[0]
    let seg = d.state.seg[0]
    // A brightness-only drag should not resend hundreds of unchanged LEDs.
    const dimOnly =
      owns(d) &&
      d.state.on &&
      seg.on &&
      seg.bri === 255 &&
      !manual.incomplete &&
      !manual.off &&
      d.state.bri !== bri &&
      manual.look.blocks.length === look.blocks.length &&
      manual.look.blocks.every(
        (b, i) => b.color === look.blocks[i].color && b.length === look.blocks[i].length,
      )
    // Pixel writes alone leave WLED's playlist timer running. Sending the
    // current effect explicitly unloads the list without changing the effect.
    if (playing(d.state) || !d.state.on || !seg.on || d.state.bri !== bri || seg.bri !== 255) {
      const setup = { id, on: true, bri: 255, ...(playing(d.state) && { fx: seg.fx }) }
      const state = await wled({ on: true, bri, tt: 0, v: true, seg: [setup] })
      stopped(d, state)
      await lists.capture(d)
      seg = verify(state, bri, id)
      if (tracker) tracker.last = runState({ ...d, state }, seg)
    }
    if (!dimOnly || !seg.frz) {
      const colors = pixels(look.blocks, count).map((c) => c.slice(1))
      for (let i = 0; i < count; i += 256) {
        // Pairing, automation access or controller selection can change while
        // the previous chunk is in flight. No subsequent writes after cancellation.
        check?.()
        const result = await wled({ tt: 0, v: true, seg: [{ id, i: [i, ...colors.slice(i, i + 256)] }] })
        stopped(d, result)
        seg = verify(result, bri, id)
        if (!seg.frz) reject('WLED did not hold the individual LED colors.', 502)
        if (tracker) tracker.last = runState({ ...d, state: result }, seg)
        // Retain ownership if a later chunk fails, but never reuse partial data.
        if (i === 0 && count > 256)
          manual = { look, signature: signature(d, seg), count, incomplete: true }
      }
    }
    await remember({ look, signature: signature(d, seg), count, off: false })
    if (tracker) tracker.last = runState({ ...d, state: { ...d.state, bri } }, seg)
    scene = sceneId && { id: sceneId, look, key: sceneKey(d, seg) }
    return applied(d, 'Custom pattern', seg)
  }
  function controllable(d) {
    if (!d.state.on) reject('Turn on the lights first.')
    if (d.info.live || d.state.seg.length !== 1 || (d.state.seg[0].frz && !owns(d)))
      reject('Exit real-time input or check the segments in WLED first.')
  }
  async function playlist(action, id, check) {
    if (!['pause', 'resume'].includes(action) || !savedId(id)) reject('Invalid playlist action.', 400)
    check()
    const d = await read()
    controllable(d)
    if (action === 'pause') {
      if (d.state.pl !== id) reject('The playlist changed. Check Now playing.')
      checkPlaylist(d)
      const { id: segment, fx } = d.state.seg[0]
      check()
      const state = await wled({ v: true, seg: [{ id: segment, fx }] })
      stopped(d, state)
      await lists.capture(d)
      return { ...d, state }
    }
    if (!(await lists.valid(d, id)))
      reject('The playlist changed or is no longer available. Check WLED.')
    const latest = await read()
    controllable(latest)
    if (latest.info.mac !== d.info.mac || latest.state.pl !== -1)
      reject('The controller or playlist changed. Check Now playing.')
    check()
    // WLED queues preset selection. Its immediate reply is the old state.
    const release = owns(latest) ? { seg: [{ id: latest.state.seg[0].id, frz: false }] } : {}
    await wled({ ps: id, ...release })
    for (let attempt = 0; attempt < 8; attempt++) {
      await delay(120 + 30 * attempt)
      const result = await read()
      if (result.info.mac !== d.info.mac || (playing(result.state) && result.state.pl !== id)) break
      if (result.state.pl === id && !result.state.seg[0]?.frz) {
        await lists.clear(d)
        await remember(null)
        return result
      }
    }
    reject('WLED did not confirm the playlist. Check Now playing.', 502)
  }
  async function power(on, check) {
    if (on && manual?.off && !manual.incomplete) {
      const d = await read()
      check()
      if (!d.state.on && matches(d) && !d.info.live && !playing(d.state))
        return apply(manual.look, manual.count, d, undefined, check)
    }
    const state = await wled({ on, v: true, tt: 0 })
    if (state.on !== on) reject('WLED did not confirm the power change.', 502)
    if (manual) await remember(on || !state.seg?.[0]?.frz ? null : { ...manual, off: true })
    return { ok: true, on }
  }
  // Do not interleave multi-part updates from two paired clients.
  let tail = Promise.resolve()
  function serialize(task) {
    const result = tail.then(task)
    tail = result.catch(() => {})
    return result
  }
  async function observe(d) {
    // A schedule can restart the playlist on its own. Retire only the hold
    // we actually observed, never a newer one queued by another client.
    const hold = lists.hasHold(d)
    if (playing(d.state) && hold) await serialize(() => lists.hasHold(d) === hold && lists.clear(d))
    await lists.refresh(d)
  }
  return {
    owns,
    identifyScene,
    drain: () => tail,
    describePlaylist: lists.describe,
    observe,
    playlist: (action, id, check) => serialize(() => playlist(action, id, check)),
    async status() {
      const d = await read()
      await observe(d)
      return d
    },
    apply: (look, count, check, run, sceneId, beforeWrite) =>
      serialize(async () => {
        check()
        const designs = run && !run.last ? run.list.cues.map((c) => c.look) : [look]
        const custom = designs.filter((l) => l?.swatches && l.pal >= 128)
        if (custom.length && !run?.last) {
          const bank = await fetchPalettes(custom.map((l) => l.pal))
          for (const l of custom) {
            if (JSON.stringify(bank.get(l.pal)) !== JSON.stringify(l.swatches))
              reject('A custom palette changed. Refresh the Effect Library and select it again.')
          }
          check()
        }
        let device = await (run ? checkedRead() : read())
        check()
        let metadata
        if (designs.some((l) => l?.native)) {
          const firmware = device.info?.ver
          metadata = await getMetadata(firmware)
          if (run) {
            device = await checkedRead()
            if (device.info?.ver !== firmware)
              reject('The controller changed. Refresh the Effect Library.')
          }
          check()
        }
        if (run) {
          // Automation has no browser snapshot. Pin the count on its first
          // serialized read and keep checking it throughout the playlist.
          run.count ??= count ?? device.info?.leds?.count
          if (!Number.isInteger(run.count) || run.count <= 0) reject('Check the LED count in WLED.')
          run.started = true
        }
        return apply(look, run ? run.count : count, device, run, check, sceneId, metadata, beforeWrite)
      }),
    confirmRun: (run, check) =>
      serialize(async () => {
        const d = await checkedRead()
        check()
        checkRun(d, run)
      }),
    turnOffRun: (run, check) =>
      serialize(async () => {
        check()
        // Read after all queued writes, even when an earlier status poll is still in flight.
        const device = await checkedRead()
        check()
        if (device.state.on === false) return
        checkRun(device, run)
        await power(false)
      }),
    power: (on, check) =>
      serialize(() => {
        check()
        return power(on, check)
      }),
    brightness: (percent, check, run) =>
      serialize(async () => {
        const device = await checkedRead()
        check()
        if (run) checkRun(device, run)
        if (!device.state.on) reject('Turn on the lights first.')
        const bri = Math.round((percent * 255) / 100)
        const state = await wled({ bri, tt: 0, v: true })
        if (!state.on || state.bri !== bri) reject('WLED did not confirm the brightness.', 502)
        if (run) {
          // Keep the ownership check strict for changes other than this dimmer write.
          checkRun({ ...device, state: { ...state, bri: device.state.bri } }, run)
          run.last = runState({ ...device, state })
        }
        return { ok: true, brightness: bri }
      }),
  }
}
