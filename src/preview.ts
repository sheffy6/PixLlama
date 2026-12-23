import { createContext, useContext, useMemo, useState } from 'react'
import { effectBytes, nativeOptions, paletteColors } from './catalog.mjs'
import { effectOf, paletteOf, type Design, type Look } from './model'
import { requiresEngine, type Library } from './library'
import index from './preview-index.json'

const names: Record<number, string> = index.names
const defaults: Record<number, number> = index.defaults
const preference = 'pixllama-wled-preview'

export function usePreviewSettings(count: number, library: Library) {
  const [enabled, setEnabled] = useState(() => localStorage.getItem(preference) !== 'off')
  const [failed, setFailed] = useState(false)
  const { paletteStops, allPalettes, allEffects, gamma } = library
  return useMemo(
    () => ({
      count,
      enabled,
      failed,
      paletteStops,
      allPalettes,
      allEffects,
      gamma,
      toggle() {
        localStorage.setItem(preference, enabled ? 'off' : 'on')
        setEnabled(!enabled)
        setFailed(false)
      },
      fail() {
        setFailed(true)
      },
    }),
    [count, enabled, failed, paletteStops, allPalettes, allEffects, gamma],
  )
}

type Settings = ReturnType<typeof usePreviewSettings>
export const PreviewContext = createContext<Settings | null>(null)
export function usePreviews() {
  return useContext(PreviewContext)!
}

function savedStops(colors: string[]) {
  return colors.map((hex, i) => {
    const n = parseInt(hex.slice(1), 16)
    return [
      colors.length === 16 ? i * 16 : Math.round((255 * i) / (colors.length - 1)),
      n >> 16,
      (n >> 8) & 255,
      n & 255,
    ]
  })
}

export function supported(id: number, name: string) {
  return names[id] === name
}
export function isAudio(id: number) {
  return index.audio.includes(id)
}
export function flashes(id: number) {
  return [1, 23, 24, 25, 26, 31, 32, 57].includes(id)
}
export function previewDescription(look: Look, description: string, settings: Settings) {
  const kind = plan(look, settings).kind
  if (kind === 'live')
    return (
      (settings.enabled && settings.count > 1024
        ? 'This strip exceeds the 1,024 LED preview limit. '
        : '') + 'View the actual output in Now playing after applying.'
    )
  if (kind === 'basic') return 'Basic preview · ' + description
  if (isAudio(look.fx))
    return 'The preview uses simulated audio. WLED uses your configured audio source.'
  if (flashes(look.fx)) return 'Flashing lights. Press play on the photo to preview.'
  if (look.fx === 104 && look.sx > 0 && look.sx <= 120)
    return 'House preview starts halfway through this gradual effect.'
  return look.native
    ? 'Previewed on your photo with WLED 16.0.1. Adjust the controls to try a different look.'
    : description
}
export function needsPalette(id: number) {
  return index.external.includes(id) || id >= 128
}

function configuration(look: Look, settings: Settings) {
  const { fx, pal, colors } = look
  if (!supported(fx, look.native ?? effectOf(fx)?.name)) return
  if (settings.allEffects.some((e) => e.id === fx && e.name === look.native && e.meta?.incompatible))
    return
  const name = look.paletteName ?? paletteOf(pal)?.name
  if (pal && pal < 128 && (!index.palettes[pal] || index.palettes[pal] !== name)) return
  const paletteId = pal || defaults[fx] || 0
  let stops
  if (needsPalette(paletteId)) {
    // Preserve the actual stop positions. An imported custom scene can also
    // carry its own samples when the board is offline or the slot has changed.
    const expected = paletteId >= 128 ? name : index.palettes[paletteId]
    const available = settings.allPalettes.some(
      (p) => p.id === paletteId && !p.unavailable && (!expected || p.name === expected),
    )
    stops = available ? settings.paletteStops?.[paletteId] : undefined
    if (look.swatches && paletteColors(stops)?.join() !== look.swatches.join())
      stops = savedStops(look.swatches)
    if (
      !stops ||
      stops[0][0] !== 0 ||
      (!stops.every((s, i) => stops!.length === 16 && s[0] === 16 * i) && stops.at(-1)?.[0] !== 255) ||
      stops.some((s, i) => i > 0 && s[0] < stops![i - 1][0])
    )
      return
  }
  return {
    fx,
    pal,
    ...effectBytes(look),
    colors: colors.map((c) => parseInt(c.slice(1), 16)),
    options: look.options ?? nativeOptions({}),
    gamma: settings.gamma,
    paletteId,
    stops,
  }
}

export function plan(look: Design, settings: Settings, count = settings.count) {
  if ('blocks' in look) return { kind: 'pattern' as const }
  const config =
    settings.enabled && !settings.failed && count <= 1024 ? configuration(look, settings) : undefined
  if (config) return { kind: 'wled' as const, config }
  return { kind: requiresEngine(look) ? ('live' as const) : ('basic' as const) }
}

type Config = NonNullable<ReturnType<typeof configuration>>
type Client = { frame: (rgb: Uint8Array) => void; fail: () => void }
const clients = new Map<number, Client>()
let worker: Worker | undefined,
  nextId = 0,
  idle = 0
function stop() {
  worker?.terminate()
  worker = undefined
  for (const client of clients.values()) client.fail()
  clients.clear()
}
function start() {
  const w = new Worker('/assets/wled/worker.js', { type: 'module', name: 'WLED previews' })
  w.onmessage = ({ data }) => {
    const client = clients.get(data.id)
    if (!client) return
    if (data.failed) stop()
    else client.frame(data.rgb)
  }
  w.onerror = w.onmessageerror = () => {
    if (worker === w) stop()
  }
  return w
}

// Share compilation across visible canvases. Back pressure keeps only the
// latest scrub/animation request for each canvas. Never queue a frame backlog.
export function openStrip(
  config: Config,
  count: number,
  still: boolean,
  draw: (frame: Uint8Array) => void,
  fail: () => void,
) {
  clearTimeout(idle)
  try {
    worker ??= start()
  } catch {
    fail()
    return
  }
  const id = ++nextId,
    w = worker
  let initialized = false,
    busy = false,
    pending: number | undefined,
    timeout = 0
  function request(ms: number) {
    if (busy) {
      pending = ms
      return
    }
    if (!clients.has(id)) return
    busy = true
    timeout = window.setTimeout(() => {
      if (worker === w) stop()
    }, 5000)
    w.postMessage({ id, ms, still, config: initialized && !still ? undefined : { ...config, count } })
    initialized = true
  }
  clients.set(id, {
    fail() {
      clearTimeout(timeout)
      fail()
    },
    frame(rgb) {
      clearTimeout(timeout)
      busy = false
      if (pending !== undefined) {
        const ms = pending
        pending = undefined
        request(ms)
      }
      draw(rgb)
    },
  })
  return {
    request,
    close() {
      clearTimeout(timeout)
      clients.delete(id)
      if (!still && worker === w) w.postMessage({ id, close: true })
      if (!clients.size) idle = window.setTimeout(stop, 3000)
    },
  }
}
