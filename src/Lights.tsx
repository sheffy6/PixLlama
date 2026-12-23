import { useEffect, useRef, useMemo } from 'react'
import { paletteOf, type Design, type Point, type Layout } from './model'
import type { PixelFeed } from './useNowPlaying'
import { chase2ColorIndex } from './catalog.mjs'

import { openStrip, plan, usePreviews } from './preview'
import { Radio } from 'lucide-react'
import { pixels } from './pattern.mjs'

const tau = 2 * Math.PI
const frac = (n: number) => n - Math.floor(n)
const wave = (n: number) => 0.5 - 0.5 * Math.cos(tau * n)
const random = (n: number) => frac(Math.sin(11.43 + 78.233 * n) * 43758.5453)
const clamp = (n: number) => Math.min(1, Math.max(0, n))
type RGB = [number, number, number]
function rgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}
function mix(a: RGB, b: RGB, p: number): RGB {
  return [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, a[2] + (b[2] - a[2]) * p]
}
function gradient(colors: RGB[], phase: number): RGB {
  const pos = frac(phase) * colors.length
  const n = Math.floor(pos)
  return mix(colors[n], colors[(n + 1) % colors.length], frac(pos))
}

// The preview uses time-based approximations. The board runs its native effect.
// Keep a stable per-LED phase so changing a slider doesn't reshuffle the layout.
function sampler(look: Design, n: number) {
  if ('blocks' in look) {
    const strip = pixels(look.blocks, n).map(rgb)
    return (i: number): [RGB, number] => [strip[i], 1]
  }
  const [a, b, c] = look.colors.map(rgb)
  const palette =
    look.swatches?.map(rgb) ??
    (look.pal === 2
      ? [look.colors[0]]
      : look.pal === 3
        ? look.colors.slice(0, 2)
        : look.pal === 4
          ? [...look.colors].reverse()
          : look.pal === 5
            ? look.colors
            : look.pal
              ? (paletteOf(look.pal)?.colors ?? look.colors)
              : look.colors
    ).map(rgb)
  const { fx } = look,
    rate = look.sx / 100,
    amount = look.ix / 100
  const sx = Math.round(rate * 255),
    ix = Math.round(amount * 255)
  return (i: number, seconds: number): [RGB, number] => {
    const phase = random(i + 2),
      seed = random(3 * i + 7)
    const x = i / n,
      t = seconds * (0.12 + rate * 1.83)
    const color = palette[Math.floor(seed * palette.length)]
    switch (fx) {
      case 0:
        return [a, 1]
      case 2:
        return [mix(b, a, wave(t * 0.5)), 1]
      case 3: {
        const q = frac(t * 0.26) * 2
        const w = 0.001 + 0.06 * amount
        const blend = clamp(0.5 + (frac(q) - x) / w)
        return [q < 1 ? mix(b, a, blend) : mix(a, b, blend), 1]
      }
      case 9:
        return [
          gradient(
            palette,
            x * 2 ** (Math.floor(ix / 29) - 4) + (seconds * (2 + Math.floor(sx / 4))) / 65.536,
          ),
          1,
        ]
      case 11: {
        const pos = wave(t * 0.28) * 0.5
        return [Math.abs(Math.min(x, 1 - x) - pos) < 0.005 + 0.1 * amount ? a : b, 1]
      }
      case 37:
        return [chase2ColorIndex(i, seconds, sx, ix) === 0 ? a : b, 1]
      case 65:
        return [gradient(palette, x * (1 + amount * 5) - t * 0.12), 1]
      case 97: {
        const sum = wave(3 * x + t * 0.57) + wave(5 * x - t * 0.41)
        return [gradient(palette, sum * 0.4 + t * 0.09), 0.32 + amount * 0.34 + sum * 0.17]
      }
      case 101:
        return [
          gradient(palette, 0.1 + wave(x * 2 + t * 0.11) * 0.5 + wave(x * 5 - t * 0.27) * 0.32),
          0.45 + amount * 0.3 + wave(8 * x + t * 0.38) * 0.25,
        ]
      case 107:
        return [
          gradient(
            palette,
            0.5 * wave(x * (1 + amount * 3) + t * 0.1) + 0.35 * wave(x * 7 - t * 0.13) + t * 0.08,
          ),
          1,
        ]
      case 115:
        return [
          gradient(palette, 0.5 * wave(x * 2 + t * 0.13) + 0.48 * wave(x * 4 - t * 0.15) + t * 0.24),
          0.6 + amount * 0.4,
        ]
      case 13:
        return [
          (i - Math.floor((seconds * 1000) / (305 - sx))) % (3 + Math.floor(ix / 16)) === 0 ? a : b,
          1,
        ]
      case 15:
        return [mix(b, a, wave((i * Math.floor(ix / 4)) / 256 - (seconds * sx) / 131.072 + 0.25)), 1]
      case 20:
        return [i === Math.floor(random(Math.floor(t * 8)) * n) ? a : b, 1]
      case 28: {
        const j = frac(x - (seconds * (1 + Math.floor(sx / 4))) / 65.536)
        const width = (1 + Math.floor((n * ix) / 1024)) / n
        return [j < width ? (c.some((v) => v) ? c : a) : j < width * 2 ? a : b, 1]
      }
      case 38:
        return [
          gradient(palette, 0.5 * x + wave(0.1 * t + x) * 0.55 + t * 0.08),
          0.2 + 0.8 * Math.pow(wave(x * (2 + amount * 3) + t * 0.35), 0.6),
        ]
      case 51:
        return [
          color,
          0.08 + 0.92 * clamp(0.32 + amount * 0.58 + Math.sin(phase * 6.28 + t * (1 + seed * 2)) * 0.55),
        ]
      case 56:
        return [gradient([a, b, c], 0.13 * t), 1]
      case 74: {
        const k = frac(t * (0.33 + seed * 0.39) + phase)
        return [color, Math.pow(1 - k, 2.2 - amount * 1.85)]
      }
      case 80:
      case 81: {
        const period =
          (sx > 100 ? 3 + Math.floor((255 - sx) / 8) : 22 + Math.floor((100 - sx) / 2)) * 0.256
        const cycles = (seconds * (0.65 + seed * 1.5)) / period + phase
        const k = frac(cycles)
        const envelope = fx === 80 ? Math.pow(wave(k), 0.66) : Math.pow(1 - k, 1.5)
        const duty = clamp((amount + 0.12 - random(i + 53 + Math.floor(cycles) * 19)) * 7)
        return [
          palette[Math.floor(random(i + Math.floor(cycles) * 53) * palette.length)],
          (0.09 + 0.91 * duty) * (0.13 + 0.87 * envelope),
        ]
      }
      case 83: {
        const fg = look.sx,
          bg = look.ix
        return [i % (fg + bg) < fg ? a : b, 1]
      }
      case 102: {
        const v = wave(t * (1.1 + seed) + phase) + 0.37 * wave(t * 3 + phase)
        return [mix(a, b, clamp(v * amount * 0.85)), 1]
      }
      default:
        return [a, 1]
    }
  }
}

// Allocate the configured LED count by image-space length. Never interpolate
// between separate cable runs, even if a jump crosses the entire photo.
function distribute(paths: Point[][], w: number, h: number, count: number) {
  const edges = paths
    .flatMap((line) =>
      line.slice(1).map(([x, y], i) => {
        const [x0, y0] = line[i]
        return { x0, y0, dx: x - x0, dy: y - y0, length: Math.hypot((x - x0) * w, (y - y0) * h) }
      }),
    )
    .filter((e) => e.length > 0)
  if (!edges.length) return { points: [], pitch: 0 }
  const total = edges.reduce((s, e) => s + e.length, 0)
  let index = 0,
    base = 0
  // The first and last handles on a continuous run mark actual light centers.
  const continuous = paths.length === 1 && count > 1
  const pitch = total / (continuous ? count - 1 : count)
  const points = Array.from({ length: count }, (_, i): Point => {
    const distance = (continuous ? i : i + 0.5) * pitch
    while (index < edges.length - 1 && distance > base + edges[index].length)
      base += edges[index++].length
    const { x0, y0, dx, dy, length } = edges[index]
    const f = (distance - base) / length
    return [(x0 + f * dx) * w, (y0 + f * dy) * h]
  })
  return { points, pitch }
}

function paintBulb(ctx: CanvasRenderingContext2D, x: number, y: number, side: number, [r, g, b]: RGB) {
  const radius = side / 2
  const light = ctx.createRadialGradient(x + radius, y + radius, 0, x + radius, y + radius, radius)
  const strength = Math.max(r, g, b) / 255
  const hue = (alpha: number) => 'rgba(' + [r, g, b, alpha].join(',') + ')'
  const core = (amount: number) =>
    'rgba(' +
    [r, g, b].map((v) => Math.min(255, Math.round(v + amount * strength))).join(',') +
    ',' +
    strength +
    ')'
  light.addColorStop(0, core(230))
  light.addColorStop(0.065, core(143))
  light.addColorStop(0.105, core(34))
  light.addColorStop(0.139, hue(0.93))
  light.addColorStop(0.225, hue(0.45))
  light.addColorStop(0.43, hue(0.17))
  light.addColorStop(0.73, hue(0.048))
  light.addColorStop(1, hue(0))
  ctx.fillStyle = light
  ctx.fillRect(x, y, side, side)
}

// Live and WLED frames normalize one channel to full intensity. Store the
// other two channels on a 22 x 22 grid for each possible dominant channel.
// One shared, immutable sheet avoids allocating hundreds of canvases per
// frame when the strip cycles through more colors than a cache can hold.
const spriteSize = 36
const colorStep = 12
const levels = Math.round(255 / colorStep) + 1
const full = (levels - 1) * colorStep
let sheet: HTMLCanvasElement | undefined
function bulbSheet() {
  if (sheet) return sheet
  const canvas = document.createElement('canvas')
  const bandWidth = levels * spriteSize
  canvas.width = 3 * bandWidth
  canvas.height = bandWidth
  const ctx = canvas.getContext('2d')!
  for (let i = 0; i < levels; i++) {
    for (let j = 0; j < levels; j++) {
      const x = i * spriteSize,
        y = j * spriteSize
      const a = i * colorStep,
        b = j * colorStep
      paintBulb(ctx, x, y, spriteSize, [full, a, b])
      paintBulb(ctx, x + bandWidth, y, spriteSize, [a, full, b])
      paintBulb(ctx, x + 2 * bandWidth, y, spriteSize, [a, b, full])
    }
  }
  sheet = canvas
  return canvas
}

// Basic previews and custom patterns can also use unnormalized colors.
const cache = new Map<number, HTMLCanvasElement>()
function bulb(color: RGB) {
  const [r, g, b] = color.map((n) => Math.min(255, Math.round(n / colorStep) * colorStep))
  const key = (r << 16) | (g << 8) | b
  const saved = cache.get(key)
  if (saved) return saved
  const sprite = document.createElement('canvas')
  sprite.width = sprite.height = 80
  paintBulb(sprite.getContext('2d')!, 0, 0, 80, [r, g, b])
  if (cache.size > 650) cache.clear()
  cache.set(key, sprite)
  return sprite
}

type Props = { layout?: Layout; count?: number; at?: number } & (
  | { look: Design; paused: boolean; reverse?: boolean; feed?: never }
  | { feed: PixelFeed; look?: never; paused?: never; reverse?: never }
)
export function Lights(props: Props) {
  const settings = usePreviews()
  const { look, count } = props
  const preview = useMemo(() => look && plan(look, settings, count), [look, settings, count])
  if (preview?.kind === 'live')
    return props.layout ? (
      <span className="live-placeholder">
        <Radio />
        Live only · View in Now playing
      </span>
    ) : (
      <span className="live-art">
        <Radio />
        Live only
      </span>
    )
  return <Simulation {...props} preview={preview} />
}
function Simulation({
  look,
  layout,
  count = 300,
  paused,
  reverse,
  feed,
  at,
  preview,
}: Props & { preview?: ReturnType<typeof plan> }) {
  const { fail } = usePreviews()
  const ref = useRef<HTMLCanvasElement>(null)
  const time = useRef(1.45)
  const timeline = at !== undefined
  const selected = look && 'fx' in look ? look.fx : undefined
  const redraw = useRef<() => void>(() => {})
  const stopped = useRef(paused)
  const playback = useRef<() => void>(() => {})
  useEffect(() => {
    stopped.current = paused
    playback.current()
  }, [paused])
  useEffect(() => {
    time.current = 1.45 + (at ?? 0)
    if (at !== undefined) redraw.current()
  }, [at, selected])
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext('2d')!
    const mini = !layout
    let points: Point[] = [],
      size = 0,
      frame = 0,
      then = 0,
      visible = false
    const n = mini ? 16 : feed ? count : Math.min(count, 5000)
    const config = preview?.kind === 'wled' ? preview.config : undefined
    const sample = look && !config ? sampler(look, n) : null
    const still = mini && !!(look && 'native' in look && look.native)
    let job: ReturnType<typeof openStrip>
    function draw(rgb?: Uint8Array) {
      if (!visible) return
      const w = canvas.width,
        h = canvas.height
      ctx.clearRect(0, 0, w, h)
      ctx.globalCompositeOperation = 'lighter'
      if (feed || rgb) {
        // Peek already reports the final strip order, including reverse,
        // grouping and offsets. Never apply segment transforms again.
        const data = feed ? feed.rgb : rgb
        if (!data || data.length !== n * 3) return
        const brightness = (feed ? feed.brightness / 255 : look!.bri / 100) ** 0.64
        if (!brightness) return
        const bulbs = bulbSheet()
        for (let i = 0; i < points.length; i++) {
          const base = (rgb && reverse ? n - 1 - i : i) * 3
          const r = data[base],
            g = data[base + 1],
            b = data[base + 2]
          const peak = Math.max(r, g, b)
          if (!peak) continue
          const [x, y] = points[i]
          const scale = 255 / (peak * colorStep)
          const band = peak === r ? 0 : peak === g ? 1 : 2
          const col = band * levels + Math.round((band === 0 ? g : r) * scale)
          const row = Math.round((band === 2 ? g : b) * scale)
          ctx.globalAlpha = (brightness * peak) / 255
          ctx.drawImage(
            bulbs,
            col * spriteSize,
            row * spriteSize,
            spriteSize,
            spriteSize,
            x - size,
            y - size,
            2 * size,
            2 * size,
          )
        }
        return
      }
      if (!sample || !look) return
      const bri = (look.bri / 100) ** 0.64
      for (let i = 0; i < points.length; i++) {
        const [x, y] = points[i]
        const [color, p] = sample(reverse ? n - i - 1 : i, time.current)
        ctx.globalAlpha = clamp((mini ? 0.18 + 0.82 * p : p) * bri)
        ctx.drawImage(bulb(color), x - size, y - size, 2 * size, 2 * size)
      }
    }
    function paint() {
      if (!visible || document.hidden) return
      if (!config) return draw()
      job ??= openStrip(config, n, still, draw, fail)
      const midpoint =
        !timeline && config.fx === 104 && config.sx > 0 && config.sx <= 120
          ? (((config.sx - 1) % 60) + 1) * 30000
          : 0
      job?.request(Math.max(0, Math.round(time.current * 1000) + midpoint))
    }
    function tick(now: number) {
      const interval = mini ? 100 : 33
      if (now - then >= interval) {
        time.current += Math.min(now - then, 150) / 1000
        then = now
        paint()
      }
      frame = requestAnimationFrame(tick)
    }
    function animate() {
      cancelAnimationFrame(frame)
      if (!visible || document.hidden || stopped.current || still) return
      if (look && 'fx' in look && look.fx !== 0 && look.fx !== 83) {
        then = performance.now()
        frame = requestAnimationFrame(tick)
      }
    }
    function start() {
      animate()
      if (!visible || document.hidden) {
        job?.close()
        job = undefined
        return
      }
      paint()
    }
    const resize = new ResizeObserver(() => {
      const dpr = Math.min(2.5, devicePixelRatio || 1)
      const w = (canvas.width = Math.round(canvas.clientWidth * dpr))
      const h = (canvas.height = Math.round(canvas.clientHeight * dpr))
      if (layout) {
        const run = distribute(layout.paths, w, h, n)
        points = run.points
        // Keep the cores distinct even on closely spaced strips. The count
        // and mapped length determine the scale in the displayed image.
        size = Math.max(3 * dpr, Math.min(w * 0.0165, h * 0.04, run.pitch * 3.9))
      } else {
        size = Math.min(w * 0.124, h * 0.46)
        points = Array.from({ length: n }, (_, i) => {
          const f = i / (n - 1)
          return [w * (0.06 + 0.88 * f), h * (0.51 + 0.115 * Math.sin(tau * f - 0.5))]
        })
      }
      start()
    })
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      start()
    })
    intersection.observe(canvas)
    resize.observe(canvas)
    redraw.current = paint
    playback.current = animate
    document.addEventListener('visibilitychange', start)
    feed?.addEventListener('frame', paint)
    return () => {
      redraw.current = () => {}
      playback.current = () => {}
      document.removeEventListener('visibilitychange', start)
      job?.close()
      feed?.removeEventListener('frame', paint)
      cancelAnimationFrame(frame)
      resize.disconnect()
      intersection.disconnect()
    }
  }, [look, layout, count, reverse, feed, preview, fail, timeline])
  return <canvas ref={ref} data-renderer={preview?.kind ?? 'output'} aria-hidden="true" />
}

export function Photo({ layout, ...props }: Props & { layout: Layout }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = ref.current!,
      photo = box.querySelector('img')!
    function size() {
      const ratio = photo.naturalWidth / photo.naturalHeight || 2
      if (box.parentElement?.classList.contains('preview')) {
        box.parentElement.style.aspectRatio = String(ratio)
      }
      const width = Math.min(box.clientWidth, box.clientHeight * ratio)
      box.style.setProperty('--fw', width + 'px')
      box.style.setProperty('--fh', width / ratio + 'px')
    }
    const resize = new ResizeObserver(size)
    resize.observe(box)
    photo.addEventListener('load', size)
    size()
    return () => {
      photo.removeEventListener('load', size)
      resize.disconnect()
    }
  }, [layout.photo])
  return (
    <div className="photo" ref={ref}>
      <div className="frame">
        <img
          draggable={false}
          src={layout.photo || '/sample-house.png'}
          alt={layout.photo ? 'Your house' : 'Sample house at dusk'}
          style={{ filter: 'brightness(' + (1 - layout.shade / 100) + ')' }}
        />
        <Lights {...props} layout={layout} />
      </div>
    </div>
  )
}
