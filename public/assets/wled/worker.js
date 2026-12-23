/*!
 * WLED preview worker. Copyright (c) 2026 PixLlama contributors, EUPL-1.2.
 * Derived from WLED v16.0.1 (c) 2016-present Christian Schwinne and contributors,
 * adapted for WebAssembly by MeowScript LLC (c) 2026. Modified 2026-12-22.
 * Source, changes and notices are available next to this file in about.html.
 * No hardware, authentication or PixLlama application APIs are needed.
 */
const FRAME = 23
// A nonzero clock keeps oscillators at different phases, as on a running board.
const CLOCK = 65_537_500
const instances = new Map()

export function segment(module, config) {
  const { count, fx, sx, ix, pal, colors, options, stops, paletteId } = config
  const x = new WebAssembly.Instance(module, { env: { js_log10: Math.log10, js_pow: Math.pow } }).exports
  x.__wasm_call_ctors()
  if (!Number.isInteger(count) || count < 1 || count > 1024 || !x.init(count, 1, 55))
    throw Error('Unsupported strip length')
  if (!Number.isInteger(fx) || fx < 0 || fx >= x.modes()) throw Error('Unsupported mode')
  x.gamma(config.gamma ?? 2.2)
  if (stops) {
    if (
      stops.length > 32 ||
      !stops.every(
        (row) => row.length === 4 && row.every((v) => Number.isInteger(v) && v >= 0 && v <= 255),
      )
    )
      throw Error('Invalid stops')
    new Uint8Array(x.memory.buffer, x.stops(), 128).set(stops.flat())
    if (!x.load(paletteId, stops.length)) throw Error('Invalid palette')
  }
  const { c1, c2, c3, o1, o2, o3 } = options
  x.set(fx, sx, ix, pal, ...colors, c1, c2, c3, +o1, +o2, +o3, 0)
  // Halloween Eyes measures its first on-time from zero. A running clock
  // immediately skips the eyes and leaves the default preview dark for 24s.
  let pointer = x.tick(fx === 82 ? 0 : CLOCK),
    elapsed = 0
  return {
    get elapsed() {
      return elapsed
    },
    render(ms) {
      // Fixed simulation steps independent of the display rate. Bound work on
      // large playlist seeks and warm stateful effects at the requested phase.
      const target = Math.floor(ms / FRAME) * FRAME
      if (target - elapsed > 96 * FRAME) {
        const skip = target - elapsed - 64 * FRAME
        pointer = x.tick(skip)
        elapsed += skip
      }
      while (elapsed < target) {
        pointer = x.tick(FRAME)
        elapsed += FRAME
      }
      const pixels = new Uint32Array(x.memory.buffer, pointer, count)
      const rgb = new Uint8Array(3 * count)
      for (let i = 0; i < count; i++) {
        const pixel = pixels[i]
        rgb[3 * i] = pixel >> 16
        rgb[3 * i + 1] = pixel >> 8
        rgb[3 * i + 2] = pixel
      }
      return rgb
    },
  }
}

export function render(module, { id, config, ms, still }) {
  if (!Number.isFinite(ms) || ms < 0 || ms > 0x7fffffff) throw Error('Invalid preview time')
  let entry = instances.get(id)
  if (config || !entry || ms < entry.strip.elapsed || ms - entry.strip.elapsed > 96 * FRAME) {
    const settings = config ?? entry.config
    entry = { config: settings, strip: segment(module, settings) }
  }
  if (!still) instances.set(id, entry)
  let frame = entry.strip.render(ms)
  // A single sample during a blink or a gap can leave a gallery tile empty.
  // Probe only still thumbnails. Never change the timing of a house preview.
  if (still) {
    for (const ticks of [1, 5, 12, 24, 48, 79, 128, 192]) {
      if (frame.some(Boolean)) break
      frame = entry.strip.render(ms + ticks * FRAME)
    }
  }
  return frame
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  // Queue messages in order, including cancellation while the module loads.
  let compiled
  self.onmessage = async ({ data }) => {
    const { id } = data
    try {
      compiled ??= WebAssembly.compileStreaming(fetch(new URL('effects.wasm', import.meta.url)))
      const module = await compiled
      if (data.close) return void instances.delete(id)
      const rgb = render(module, data)
      self.postMessage({ id, rgb }, [rgb.buffer])
    } catch {
      instances.delete(id)
      self.postMessage({ id, failed: true })
    }
  }
}
