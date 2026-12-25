import { randomUUID } from 'node:crypto'
import { effects, validLook, paletteColors, nativeOptions } from './src/catalog.mjs'
import { savedId } from './playlists.mjs'

function fail(message, status = 400, apiCode) {
  throw Object.assign(new Error(message), { status, apiCode })
}
function title(name) {
  if (typeof name !== 'string' || !name.trim() || name.length > 50)
    fail('Use a name with 1 to 50 characters.')
  return name.trim()
}

// A cue owns its design. Editing or deleting the original scene must never
// change what a saved playlist sends to the lights.
function snapshot({ name, look, seconds, fade } = {}) {
  if (!validLook(look, true)) fail('Check the designs in this playlist.')
  if (
    !Number.isInteger(seconds * 10) ||
    seconds < 1 ||
    seconds > 3600 ||
    !Number.isInteger(fade * 10) ||
    fade < 0 ||
    fade > Math.min(30, seconds) ||
    typeof seconds !== 'number' ||
    typeof fade !== 'number'
  )
    fail('Each scene must be 1–3,600 seconds, with a fade-in of 0–30 seconds within that time.')
  const { fx, pal, colors, bri, sx, ix, blocks, swatches } = look
  return {
    name: title(name),
    seconds,
    fade,
    look: blocks
      ? { bri, blocks: blocks.map(({ color, length }) => ({ color, length })) }
      : {
          fx,
          pal,
          colors,
          bri,
          sx,
          ix,
          ...(swatches ? { swatches } : {}),
          ...(look.paletteName && { paletteName: look.paletteName }),
          ...(look.native && { native: look.native, options: look.options }),
        },
  }
}

export function editShows(shows = [], update) {
  if (update.action === 'deletePlaylist') {
    if (!shows.some((s) => s.id === update.id)) fail('Playlist unavailable.', 404, 'PLAYLIST_NOT_FOUND')
    return shows.filter((s) => s.id !== update.id)
  }
  const { id, name, repeats, cues } = update.list || {}
  if (id !== undefined && !shows.some((s) => s.id === id))
    fail('Playlist unavailable.', 404, 'PLAYLIST_NOT_FOUND')
  if (!id && shows.length >= 32) fail('Playlist limit reached (32). Delete a playlist to make room.')
  if (
    !Number.isInteger(repeats) ||
    repeats < 0 ||
    repeats > 255 ||
    !Array.isArray(cues) ||
    !cues.length ||
    cues.length > 32 ||
    cues.some((c) => !c)
  )
    fail('Choose a repeat count and add 1–32 scenes.')
  return [
    { id: id ?? randomUUID(), name: title(name), repeats, cues: cues.map(snapshot) },
    ...shows.filter((s) => s.id !== id),
  ]
}

const pct = (n) => Math.round((n * 100) / 255)
const byte = (n) => Number.isInteger(n) && n >= 0 && n <= 255
function presetLook(p, notes, bank, count, library) {
  if (!p || p.playlist || p.win || p.on === false || !Array.isArray(p.seg)) return
  // WLED can pad saved presets with disabled segments marked stop:0.
  const segments = p.seg.filter((s) => s && s.stop !== 0)
  const s = segments[0]
  if (segments.length > 1) {
    // Older projects may overlay several effects on the very same strip.
    // Don't combine independent runs or change any segment boundaries.
    if (!count || !segments.every((a) => a.start === 0 && a.stop === count)) return
    notes.add('Overlapping effects use the first layer only.')
  }
  if (
    !s ||
    (count && s.stop !== undefined && (!Number.isInteger(s.stop) || s.stop < count)) ||
    s.on === false ||
    s.frz ||
    s.i ||
    s.mi ||
    s.of ||
    s.spc ||
    s.grp > 1 ||
    s.start > 0
  )
    return
  if (count && s.stop > count) notes.add('Longer presets are trimmed to the current strip.')
  const effect = library?.extraEffects.find((e) => e.id === s.fx) ?? effects.find((e) => e.id === s.fx)
  if (!effect || effect.meta?.incompatible || (library?.missingEffects.includes(s.fx) && !effect.meta))
    return
  if ([s.sx, s.ix, s.bri, p.bri].some((n) => n !== undefined && !byte(n))) return
  const colors = ['#ffd498', '#000000', '#000000'].map((fallback, i) => {
    const c = s.col?.[i]
    if (!Array.isArray(c) || c.length < 3 || !c.slice(0, 3).every(byte))
      return effect.colors?.[i] || fallback
    if (c[3]) notes.add('White channels are omitted in RGB previews and playback.')
    return (
      '#' +
      c
        .slice(0, 3)
        .map((n) => n.toString(16).padStart(2, '0'))
        .join('')
    )
  })
  const slider = (v, def) => (v === undefined ? def : s.fx === 83 ? v + 1 : pct(v))
  if (p.bri === undefined) notes.add('Missing brightness defaults to 80%.')
  if (!effect.meta && (s.rev || s.o1 || s.o2 || s.o3 || s.c1 || s.c2 || s.c3))
    notes.add('Uses your PixLlama wiring order and default effect options.')
  if (!effect.meta && effect.pal && !s.pal)
    notes.add('Default palettes are mapped to PixLlama equivalents.')
  const look = {
    fx: s.fx,
    pal: effect.pal === 0 ? 0 : s.fx === 9 ? 11 : s.pal || effect.pal,
    colors,
    bri: pct(((p.bri ?? 204) * (s.bri ?? 255)) / 255),
    sx: slider(s.sx, effect.sx),
    ix: slider(s.ix, effect.ix),
  }
  if (effect.meta) {
    if (
      [s.c1, s.c2, s.c3].some((n) => n !== undefined && !byte(n)) ||
      s.c3 > 31 ||
      [s.o1, s.o2, s.o3].some((v) => v !== undefined && typeof v !== 'boolean' && v !== 0 && v !== 1)
    )
      return
    look.native = effect.name
    look.options = nativeOptions(effect.meta.defaults, s)
    look.sx = s.sx ?? effect.sx
    look.ix = s.ix ?? effect.ix
    look.pal = effect.meta.palette ? (s.pal ?? effect.pal) : 0
    notes.add('Live-only effects play on WLED. Check their output in Now playing.')
  }
  const palette = library?.extraPalettes.find((p) => p.id === look.pal)
  if (look.pal >= 128) {
    look.swatches = bank.get(look.pal)
    if (look.swatches)
      notes.add('Custom WLED palettes must stay unchanged on the controller to play accurately.')
  } else if (palette && look.pal !== 0) {
    look.paletteName = palette.name
    if (palette.colors.length) look.swatches = palette.colors
  } else if (look.pal && library?.missingPalettes.includes(look.pal)) return
  return validLook(look, true) ? look : undefined
}

function tenths(value, index, fallback) {
  const n = Array.isArray(value) ? value[Math.min(index, value.length - 1)] : value
  return Number.isInteger(n) && n >= 0 ? n / 10 : fallback
}

// Read only the preset fields supported by the studio. Never return or replay
// raw WLED commands, macros, network metadata or nested playlists.
export function importShows(raw, bank = new Map(), count, library) {
  const result = []
  const label = (id) =>
    typeof raw[id]?.n === 'string' && raw[id].n.trim() ? raw[id].n.trim().slice(0, 50) : 'Preset ' + id
  for (const [key, entry] of Object.entries(raw ?? {})) {
    const p = entry?.playlist
    if (!savedId(Number(key)) || !Array.isArray(p?.ps)) continue
    const cues = [],
      skipped = [],
      notes = new Set()
    if (p.r || p.repeat < 0) notes.add('Shuffle is off in this copy.')
    if (p.end) notes.add('The last scene stays on instead of loading an end preset.')
    if (p.ps.length > 32) notes.add('Only the first 32 steps were checked for supported scenes.')
    for (const [i, id] of p.ps.slice(0, 32).entries()) {
      const look = savedId(id) && presetLook(raw[id], notes, bank, count, library)
      if (!look) {
        skipped.push(savedId(id) ? label(id) : 'Step ' + (i + 1))
        continue
      }
      const duration = tenths(p.dur, i, 10)
      const seconds = Math.min(3600, Math.max(1, duration))
      const transition = tenths(p.transition, i, 0)
      const fade = Math.min(seconds, 30, transition)
      if (seconds !== duration || fade !== transition)
        notes.add('Some durations or fades were adjusted to fit PixLlama limits.')
      cues.push({ name: label(id), look, seconds, fade })
    }
    const repeats = Number.isInteger(p.repeat) ? Math.min(255, Math.abs(p.repeat)) : 0
    result.push({
      source: Number(key),
      list: { name: label(key), repeats, cues },
      skipped,
      notes: [...notes],
    })
  }
  return result
}

// WLED exposes custom palette samples at the end of its paginated palx
// endpoint. Read only the pages needed by imported or queued designs.
export async function paletteBank(ids, page) {
  const needed = new Set(ids.filter((id) => Number.isInteger(id) && id >= 128 && id <= 255))
  const bank = new Map()
  if (!needed.size) return bank
  const first = await page(0)
  if (!Number.isInteger(first?.m) || first.m < 0 || first.m > 255) return bank
  for (let i = first.m; i >= Math.max(0, first.m - 15) && needed.size; i--) {
    const data = i === 0 ? first : await page(i)
    let custom = false
    for (const [key, colors] of Object.entries(data?.p ?? {})) {
      const id = Number(key)
      if (id >= 128) custom = true
      const samples = paletteColors(colors)
      if (!needed.has(id) || !samples) continue
      bank.set(id, samples)
      needed.delete(id)
    }
    if (!custom) break
  }
  return bank
}

// One active playlist and at most one suspended schedule per controller.
// The server owns both timers. Each step is serialized with normal
// commands, and a stop invalidates even a step waiting on a status read.
export function createPlayer(output, isSavedVersion = () => true) {
  let current = null,
    hold = null,
    error = ''
  function cancelHold() {
    clearTimeout(hold?.timer)
    hold = null
  }
  function endRun() {
    clearTimeout(current?.timer)
    current = null
    error = ''
  }
  function stop() {
    cancelHold()
    endRun()
  }
  function revokeAutomation() {
    cancelHold()
    if (current?.automated) endRun()
  }
  function conflict() {
    fail('Playback changed. Check Now playing and try again.', 409)
  }
  // Keep the original snapshot, credential and automation run ID. Home
  // Assistant can still address its scheduled stop after a manual detour.
  function suspend() {
    if (!current?.automated) return
    const { list, runId, count, check, index, cycle, step } = current
    hold = {
      id: randomUUID(),
      policy: 'next',
      scheduled: {
        list,
        runId,
        count,
        check,
        index,
        cycle,
        step,
        left: current.ready ? remaining(current) : undefined,
      },
    }
  }
  function overrideStatus(timed) {
    if (!hold) return {}
    const { id, policy, until, scheduled } = hold
    return {
      override: {
        id,
        policy,
        playlistId: scheduled.list.id,
        name: scheduled.list.name,
        ...(timed && until && { remainingMs: Math.max(0, until - Date.now()) }),
      },
    }
  }
  // Take over inside the controller queue, only once the entire design passes
  // preflight. A slow read must never interrupt a newer run or a pending stop.
  async function takeOver(look, count, check, sceneId) {
    const expected = current,
      priorHold = hold
    let interrupted = false,
      tracker
    const guard = () => {
      check()
      if (tracker && (hold?.output !== tracker || tracker.stopping)) conflict()
    }
    try {
      return await output.apply(look, count, guard, undefined, sceneId, () => {
        check()
        if (current !== expected || hold !== priorHold || current?.stopping || hold?.output?.stopping)
          conflict()
        interrupted = !!current
        suspend()
        endRun()
        if (hold) {
          tracker = { started: true }
          hold.output = tracker
          return tracker
        }
      })
    } catch (e) {
      if (tracker && tracker === hold?.output && !tracker.stopping) cancelHold()
      if (interrupted)
        fail('Playlist stopped. ' + (e.status ? e.message : 'Check the lights.'), e.status || 502)
      throw e
    }
  }
  function dismiss() {
    error = ''
  }
  function nextIndex(run) {
    if (run.index + 1 < run.list.cues.length) return run.index + 1
    if (!run.list.repeats || run.cycle < run.list.repeats) return 0
  }
  function remaining(run) {
    return run.paused ? run.left : Math.max(0, run.deadline - performance.now())
  }
  function status(timed = false) {
    if (!current) return { error, ...overrideStatus(timed) }
    const { list, index, cycle } = current
    const next = nextIndex(current)
    return {
      ...overrideStatus(timed),
      ...(error && { error }),
      runId: current.runId,
      ...(!isSavedVersion(list) && { savedChanges: true }),
      automated: current.automated,
      stopping: !!current.stopping,
      id: list.id,
      name: list.name,
      scene: list.cues[index].name,
      index,
      total: list.cues.length,
      cycle,
      repeats: list.repeats,
      next: next === undefined ? undefined : list.cues[next].name,
      paused: current.paused,
      ready: !!current.ready,
      step: current.step,
      seconds: list.cues[index].seconds,
      ...(timed && current.ready && { remainingMs: Math.round(remaining(current)) }),
    }
  }
  // The automation endpoint addresses the suspended schedule. The studio
  // addresses the visible manual playlist. Unrelated manual runs stay private.
  function automationStatus() {
    if (!hold) return status()
    const { list, runId } = hold.scheduled
    return {
      id: list.id,
      name: list.name,
      runId,
      paused: true,
      automated: true,
      overridden: true,
      ...(error && { error }),
      stopping: !!(current ?? hold.output)?.stopping,
    }
  }
  // Only an explicit Stop should switch off the lights. A handoff, a
  // completed loop or a revoked session just cancels future cues.
  async function stopAndTurnOff(runId, check, automated = false) {
    const scheduled = automated ? hold?.scheduled : undefined
    const run = current ?? (scheduled ? hold.output : undefined)
    const owns = () => current === run || hold?.output === run
    if (!run) return { ...status(), offConfirmed: false }
    if (runId !== undefined && runId !== (scheduled || run).runId)
      fail('Another playlist is now playing.', 409)
    check()
    // A pending first read will fail its active() check before any write.
    if (!run.started) {
      stop()
      return { ...status(), offConfirmed: false }
    }
    clearTimeout(run.timer)
    // A second Stop waits for the same WLED confirmation. Keep the run
    // visible until then so observers don't refresh power state too early.
    run.stopping ??= output.turnOffRun(run, () => {
      if (!owns()) fail('Playback changed. Check the lights.', 409)
      check()
    })
    try {
      await run.stopping
      if (owns()) stop()
    } catch (e) {
      if (owns()) {
        stop()
        error =
          e.status === 409
            ? e.message
            : 'Playlist stopped. Lights may still be on. Check Now playing or use Turn off.'
      }
      if (e.status === 502)
        fail('Playlist stopped. Power-off not confirmed. Check Now playing or use Turn off.', 502)
      throw e
    }
    return { ...status(), offConfirmed: true }
  }
  async function start(list, count, check, automated = false, switchFrom) {
    if (switchFrom) {
      controls(switchFrom.runId, switchFrom.step, check)
      if (current.list.id === list.id) conflict()
    } else if (automated && hold) {
      if (hold.policy !== 'next')
        fail('Manual override is active. Resume the scheduled playlist in PixLlama.', 409)
    } else if (current) {
      if (
        automated &&
        current.automated &&
        current.ready &&
        !current.stopping &&
        current.list.id === list.id
      )
        return status()
      fail('A playlist is already playing. Refresh to switch playlists.', 409)
    }
    return begin(list, count, check, { automated, switchFrom })
  }
  async function begin(list, count, check, { automated, switchFrom, resume, requestCheck }) {
    let prior = current,
      priorHold = hold
    const run = {
      list,
      check,
      automated,
      paused: false,
      runId: resume?.runId ?? randomUUID(),
      index: resume?.index ?? 0,
      cycle: resume?.cycle ?? 1,
      step: resume ? resume.step + 1 : 0,
    }
    // Fresh starts are visible immediately so Stop can cancel a pending read.
    // Replacements leave the prior timer and controls untouched until commit.
    let staged = !!(prior || priorHold)
    if (!staged) {
      stop()
      current = run
    }
    function active() {
      if (staged) {
        if (current !== prior || hold !== priorHold || prior?.stopping || priorHold?.output?.stopping)
          conflict()
        if (switchFrom) controls(switchFrom.runId, switchFrom.step, check)
        requestCheck?.()
      } else if (run !== current || run.stopping) fail('Playback stopped.', 409)
      check()
    }
    function commit(verify) {
      active()
      if (!resume && !isSavedVersion(list)) fail('Refresh to play the latest saved playlist.', 409)
      if (!staged) return
      verify(prior ?? priorHold.output)
      if (automated) cancelHold()
      else suspend()
      endRun()
      current = run
      if (hold) hold.output = undefined
      staged = false
      prior = priorHold = null
    }
    function schedule(ms) {
      run.left = ms
      if (run.paused) return
      run.deadline = performance.now() + ms
      run.timer = setTimeout(() => {
        if (current === run && !run.stopping && !run.paused) void advance()
      }, ms)
      run.timer.unref()
    }
    function advance(requestCheck) {
      const next = nextIndex(run)
      if (next === undefined) {
        // A finite manual playlist leaves its final look in place until the
        // schedule resumes, just like an individually applied effect.
        if (hold) hold.output = { started: true, last: run.last }
        return endRun()
      }
      if (!next) run.cycle++
      run.index = next
      run.step++
      return step(false, requestCheck)
    }
    // Keep the original starter's authorization on all subsequent cues.
    run.advance = advance
    run.schedule = schedule
    run.active = active
    async function step(first, requestCheck) {
      run.ready = false
      try {
        active()
        const cue = list.cues[run.index]
        const began = performance.now()
        await output.apply(
          cue.look,
          count,
          () => {
            active()
            requestCheck?.()
          },
          run,
          undefined,
          first ? commit : undefined,
        )
        active()
        run.ready = true
        const duration = first && resume?.left != null ? resume.left : cue.seconds * 1000
        schedule(Math.max(100, duration - (performance.now() - began)))
      } catch (e) {
        if (current === run && !run.stopping) {
          stop()
          error = e.status ? e.message : 'Check the controller before restarting.'
          if (first && (switchFrom || resume)) error = 'Playback stopped. ' + error
        }
        if (first || requestCheck) throw e
      }
    }
    await step(true)
    return status()
  }
  async function resumeSchedule(id, check) {
    if (!hold || id !== hold.id) conflict()
    const saved = hold.scheduled
    check()
    try {
      return await begin(saved.list, saved.count, saved.check, {
        automated: true,
        resume: saved,
        requestCheck: check,
      })
    } catch (e) {
      if (hold?.id === id && e.code === 'RUN_CHANGED') {
        stop()
        error = e.message
      }
      throw e
    }
  }
  function override(id, policy, check) {
    if (!hold || hold.id !== id || (current ?? hold.output)?.stopping) conflict()
    if (!['next', '15', '30', '60', 'manual'].includes(policy))
      fail('Choose a manual override duration.')
    check()
    clearTimeout(hold.timer)
    // A fresh identity invalidates an earlier timer even if its WLED read is in progress.
    const next = { id: randomUUID(), policy, scheduled: hold.scheduled, output: hold.output }
    hold = next
    error = ''
    if (policy !== 'next' && policy !== 'manual') {
      const ms = Number(policy) * 60000
      next.until = Date.now() + ms
      next.timer = setTimeout(async () => {
        try {
          await resumeSchedule(next.id, () => {})
        } catch (e) {
          if (hold !== next) return
          next.policy = 'manual'
          delete next.until
          error = 'Couldn’t resume the schedule. ' + (e.status ? e.message : 'Check the controller.')
        }
      }, ms)
      next.timer.unref()
    }
    return status(true)
  }
  function controls(runId, step, check) {
    const run = current
    if (!run || run.runId !== runId || run.step !== step || !run.ready || run.stopping)
      fail('Playback changed. Check Now playing and try again.', 409)
    check()
    run.active()
    return run
  }
  // A paused playlist has no timer to detect an outside takeover. End only
  // that run if a controller read confirms that ownership was lost.
  async function checkedCommand(run, command) {
    try {
      return await command()
    } catch (e) {
      if (
        run &&
        (current === run || hold?.output === run) &&
        !run.stopping &&
        e.code === 'RUN_CHANGED'
      ) {
        stop()
        error = e.message
      }
      throw e
    }
  }
  async function transport(action, runId, step, check) {
    const run = controls(runId, step, check)
    if (action === 'skip') {
      if (nextIndex(run) === undefined) fail('Already on the last scene.', 409)
      clearTimeout(run.timer)
      await run.advance(check)
    } else if (action === 'pause' && !run.paused) {
      clearTimeout(run.timer)
      run.left = remaining(run)
      run.paused = true
      run.step++
    } else if (action === 'resume' && run.paused) {
      await checkedCommand(run, () => output.confirmRun(run, () => controls(runId, step, check)))
      controls(runId, step, check)
      run.paused = false
      run.step++
      run.schedule(run.left)
    } else fail('Playback changed. Check Now playing and try again.', 409)
    return status(true)
  }
  function brightness(percent, runId, step, check) {
    function guard() {
      check()
      if (runId) return controls(runId, step, check)
      if (current) fail('A playlist started. Check Now playing.', 409)
      if (hold?.output !== prior || prior?.stopping) conflict()
      return prior
    }
    const prior = hold?.output
    const run = guard()
    return checkedCommand(run, () => output.brightness(percent, guard, run))
  }
  return {
    start,
    stop,
    takeOver,
    stopAndTurnOff,
    status,
    automationStatus,
    revokeAutomation,
    override,
    resumeSchedule,
    dismiss,
    transport,
    brightness,
  }
}
