import { effects as catalog, palettes as swatches } from './catalog.mjs'

export type Effect = {
  id: number
  name: string
  category: string
  description: string
  pal: number
  secondary: string
  sx: number
  ix: number
  colors?: string[]
  meta?: {
    labels: string[]
    colors: string[]
    palette: boolean
    incompatible: boolean
    matrix: boolean
    audio: boolean
    defaults: Record<string, number>
  }
  matrix?: boolean
  unavailable?: boolean
}
export type Palette = {
  id: number
  name: string
  label: string
  colors: string[]
  unavailable?: boolean
}
export const effects = catalog as Effect[]
export const palettes = swatches as Palette[]
export type Visibility = Record<'effects' | 'palettes', Record<string, boolean>>
export type Look = {
  native?: string
  options?: { c1: number; c2: number; c3: number; o1: boolean; o2: boolean; o3: boolean }
  paletteName?: string
  swatches?: string[]
  fx: number
  pal: number
  colors: string[]
  bri: number
  sx: number
  ix: number
}
export type Block = { color: string; length: number }
export type Pattern = { bri: number; blocks: Block[] }
export type Design = Look | Pattern
export type Point = [number, number]
export type Layout = { photo: string | null; paths: Point[][]; shade: number; pitchInches?: number }
export type Cue = { name: string; look: Design; seconds: number; fade: number }
export type Show = { id?: string; name: string; repeats: number; cues: Cue[] }
export type ShowStatus = {
  override?: {
    id: string
    name: string
    playlistId: string
    policy: 'next' | '15' | '30' | '60' | 'manual'
    remainingMs?: number
  }
  savedChanges?: boolean
  step?: number
  ready?: boolean
  paused?: boolean
  next?: string
  seconds?: number
  remainingMs?: number
  runId?: string
  automated?: boolean
  stopping?: boolean
  offConfirmed?: boolean
  id?: string
  name?: string
  scene?: string
  index?: number
  total?: number
  error?: string
  cycle?: number
  repeats?: number
}
export type Studio = {
  library?: Visibility
  playlists?: (Show & { id: string })[]
  layout: Layout | null
  revision: number
  scenes: { id: string; name: string; look: Design }[]
}
export type Playlist = {
  id: number
  name: string
  override?: boolean
  current?: string
  next?: string
  seconds?: number
}
export type DeviceInfo = {
  name: string
  peek: boolean
  feedStatus?: 'idle' | 'connecting' | 'live' | 'unavailable'
  rgbw: boolean
  effects: number
  ready: boolean
  frozen: boolean
  version: string
  count: number
  segments: number
}
export type Controller = DeviceInfo & {
  targetId: string
  scene?: string
  playlist: Playlist | null
  effect: string
  brightness: number
  on: boolean
  reverse: boolean
  host: string
}
export const effectOf = (id: number) => effects.find((e) => e.id === id)!
export const paletteOf = (id: number) => palettes.find((p) => p.id === id)!
export function defaults(fx: number, bri = 80): Look {
  const { pal, colors = [], sx, ix } = effectOf(fx)
  return {
    fx,
    pal,
    colors: [colors[0] || '#ffd498', colors[1] || '#000000', colors[2] || '#000000'],
    bri,
    sx,
    ix,
  }
}
export const sample: Layout = {
  photo: null,
  shade: 16,
  paths: [
    [
      [53, 505],
      [356, 246],
      [648, 506],
    ],
    [
      [635, 485],
      [858, 486],
      [1053, 403],
      [1246, 488],
      [1396, 488],
    ],
    [
      [1381, 509],
      [1561, 352],
      [1736, 508],
    ],
    [
      [1451, 316],
      [1261, 316],
      [1044, 128],
      [826, 315],
      [631, 315],
    ],
    [
      [154, 742],
      [154, 551],
      [569, 551],
      [569, 742],
    ],
  ].map((path) => path.map(([x, y]) => [x / 1774, y / 887] as Point)),
}
export function studioHeaders() {
  return { 'X-PixLlama': 'studio' }
}
export function unpaired() {
  window.dispatchEvent(new Event('studio-unpaired'))
}

export type ApiErrorCode =
  'STALE_REVISION' | 'STUDIO_BUSY' | 'PLAYBACK_CHANGED' | 'PLAYLIST_ACTIVE' | 'PLAYLIST_NOT_FOUND'

export class ApiError extends Error {
  readonly status: number
  readonly code?: ApiErrorCode

  constructor(message: string, status: number, code?: ApiErrorCode) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function api<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api/' + path, {
    signal,
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...studioHeaders(),
      ...(body && typeof body === 'object' && 'list' in body ? { 'X-Playlist': '1' } : {}),
      ...(body && typeof body === 'object' && 'library' in body ? { 'X-Library': '1' } : {}),
      ...(body && typeof body === 'object' && 'layout' in body ? { 'X-Layout': '1' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 401 && path !== 'session') unpaired()
  const value = await res.json()
  if (!res.ok) throw new ApiError(value.error, res.status, value.code)
  return value
}
