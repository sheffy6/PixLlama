import { readFile, rename, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

export const savedId = (id) => Number.isInteger(id) && id > 0 && id <= 250
export const playing = (state) => state.pl === 0 || savedId(state.pl)

function catalog(raw) {
  const entries = new Map()
  // Never pass through preset commands, network settings or the controller ID.
  for (const [key, value] of Object.entries(raw)) {
    const id = Number(key)
    if (!savedId(id)) continue
    const name = typeof value?.n === 'string' ? value.n.trim().slice(0, 80) : ''
    const p = value?.playlist
    let list
    if (Array.isArray(p?.ps) && p.ps.length && p.ps.every(savedId)) {
      list = {
        ids: p.ps,
        durations: Array.isArray(p.dur) ? p.dur : [p.dur ?? 100],
        shuffle: !!p.r || p.repeat < 0,
        loop: !p.repeat,
      }
    }
    entries.set(id, { name, list })
  }
  return entries
}

// Only time a change observed while Peek is connected. WLED gives us the
// preset ID and configured duration, but not the current playback position.
function track(info, list, ps, entries, clock) {
  const name = (id) => entries?.get(id)?.name || 'Preset ' + id
  if (!savedId(ps) || ps === info.id) return
  info.current = name(ps)
  if (!list || list.shuffle) return
  const { ids, durations, loop } = list
  const i = ids.indexOf(ps)
  if (i < 0 || ids.lastIndexOf(ps) !== i) return
  const next = ids[i + 1] ?? (loop ? ids[0] : null)
  const dur = durations[i] ?? durations.at(-1)
  if (!next || next === ps || !Number.isInteger(dur) || dur <= 0) return
  info.next = name(next)
  if (!clock) return
  const now = performance.now()
  if (clock.id !== info.id || clock.ps !== ps) {
    clock.started = clock.id === info.id && clock.next === ps ? now : undefined
    Object.assign(clock, { id: info.id, ps, next })
  }
  if (clock.started !== undefined) {
    const seconds = Math.ceil((clock.started + dur * 100 - now) / 1000)
    if (seconds > 0) info.seconds = seconds
  }
}

export async function playlists({ dataDir, fetchPresets }) {
  const file = resolve(dataDir, 'playlist-override.json')
  let held
  try {
    held = JSON.parse(await readFile(file, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  let cache, loading
  async function load(mac, fresh = false) {
    if (!fresh && cache && cache.mac === mac && Date.now() < cache.until) return cache.entries
    while (loading) {
      await loading.catch(() => {})
      if (!fresh && cache && cache.mac === mac) return cache.entries
    }
    loading = fetchPresets().then((raw) => {
      const entries = catalog(raw)
      cache = { mac, entries, until: Date.now() + 60000 }
      return entries
    })
    try {
      return await loading
    } finally {
      loading = null
    }
  }
  async function save(value) {
    await writeFile(file + '.tmp', JSON.stringify(value), { mode: 0o600 })
    await rename(file + '.tmp', file)
    held = value
  }
  function entry(d) {
    return cache?.mac === d.info.mac ? cache?.entries.get(d.state.pl) : undefined
  }
  function matches(d) {
    return held && held.mac === d.info.mac && savedId(held.id)
  }
  function describe(d, clock) {
    const { pl, ps } = d.state
    if (!playing(d.state)) {
      if (clock) clock.id = undefined
      if (pl === -1 && matches(d)) return { id: held.id, name: held.name, override: true }
      return null
    }
    const preset = entry(d)
    const info = { id: pl, name: preset?.name || (pl ? 'Playlist ' + pl : 'Unsaved playlist') }
    if (d.state.on && !d.info.live)
      track(info, preset?.list, ps, cache?.mac === d.info.mac ? cache?.entries : null, clock)
    if (clock && !info.next) clock.id = undefined
    return info
  }
  return {
    describe,
    async refresh(d) {
      if (savedId(d.state.pl)) await load(d.info.mac).catch(() => {})
    },
    // All writes here run in lightOutput's serialized command queue.
    async capture(d) {
      if (!playing(d.state)) return
      if (!entry(d)) await load(d.info.mac).catch(() => {})
      const { id, name } = describe(d)
      await save({ id, name, mac: d.info.mac, list: entry(d)?.list })
    },
    async valid(d, id) {
      if (d.state.pl !== -1 || !matches(d) || held.id !== id) return false
      const preset = (await load(d.info.mac, true)).get(id)
      return (
        !!preset?.list &&
        (!held.list ||
          (JSON.stringify(preset.list) === JSON.stringify(held.list) &&
            (preset.name || 'Playlist ' + id) === held.name))
      )
    },
    async clear(d) {
      if (matches(d)) await save(null)
    },
    hasHold: (d) => matches(d) && held,
  }
}
