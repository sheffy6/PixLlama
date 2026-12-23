import { useEffect, useMemo, useState } from 'react'
import { nativeOptions } from './catalog.mjs'
import {
  api,
  effects,
  palettes,
  defaults,
  effectOf,
  paletteOf,
  type Controller,
  type Design,
  type Look,
  type Effect,
  type Palette,
  type Visibility,
} from './model'

type Discovery = {
  targetId: string
  paletteStops?: Record<number, number[][]>
  gamma?: number
  extraEffects: Effect[]
  extraPalettes: Palette[]
  missingEffects: number[]
  matrixEffects: number[]
  missingPalettes: number[]
  warning: string
}
export type Kind = keyof Visibility
export const keyOf = (item: Effect | Palette) => item.id + ':' + item.name
export const recommended = (item: Effect | Palette) =>
  ('pal' in item ? effectOf(item.id) : paletteOf(item.id))?.name === item.name
export const available = (item: Effect | Palette) =>
  !item.unavailable && !('pal' in item && item.meta?.incompatible)
export const shown = (item: Effect | Palette, values: Record<string, boolean> = {}) =>
  available(item) && (values[keyOf(item)] ?? recommended(item))

export function paletteSlots(id: number) {
  return id === 2 ? 1 : id === 3 ? 2 : id === 4 || id === 5 ? 3 : 0
}
export function withPalette(look: Look, p: Palette): Look {
  const { paletteName, swatches, ...base } = look
  const colors = look.native ? [...look.colors] : defaults(look.fx).colors
  const slots = paletteSlots(p.id)
  if (slots && !look.native)
    colors.splice(
      0,
      slots,
      ...(p.colors.length ? p.colors : ['#ff1427', '#fff3d8', '#0cc35b']).slice(0, slots),
    )
  return {
    ...base,
    pal: p.id,
    colors,
    ...(!recommended(p) && {
      paletteName: p.name,
      ...(p.id > 5 && p.colors.length && { swatches: p.colors }),
    }),
  }
}
export function requiresEngine(look: Design) {
  return (
    'fx' in look && !!(look.native || (look.paletteName && !look.swatches && !paletteSlots(look.pal)))
  )
}
export function makeLook(effect: Effect, bank: Palette[], bri = 80): Look {
  if (!effect.meta) return defaults(effect.id, bri)
  const look: Look = {
    fx: effect.id,
    native: effect.name,
    bri,
    ix: effect.ix,
    sx: effect.sx,
    pal: 0,
    colors: ['#ffd498', '#000000', '#000000'],
    options: nativeOptions(effect.meta.defaults),
  }
  const p = bank.find((p) => p.id === effect.pal && available(p))
  return p && p.id !== 0 ? withPalette(look, p) : look
}
export function resolveEffect(look: Look, items: Effect[]): Effect {
  if (!look.native) return effectOf(look.fx)
  return (
    items.find((e) => e.id === look.fx && e.name === look.native) ?? {
      id: look.fx,
      name: look.native,
      category: 'WLED',
      description: 'Connect WLED and refresh the Effect Library to load controls.',
      unavailable: true,
      sx: look.sx,
      ix: look.ix,
      pal: look.pal,
      secondary: '',
    }
  )
}
export function resolvePalette(look: Look, bank: Palette[]): Palette {
  const name = look.paletteName || paletteOf(look.pal)?.name
  return (
    bank.find((p) => p.id === look.pal && (!name || p.name === name)) ?? {
      id: look.pal,
      name: name || 'Default',
      label: name || 'Default',
      colors: look.swatches ?? [],
    }
  )
}

export function useLibrary(
  controller: Controller | undefined,
  prefs: Visibility | undefined,
  open: boolean,
  native: boolean,
) {
  const target = controller?.targetId
  const firmware = controller?.version
  const [loaded, setLoaded] = useState<Discovery>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const needed = open || native || !!prefs
  useEffect(() => {
    setLoaded(undefined)
    setError('')
  }, [target, firmware])
  useEffect(() => {
    if (!target || !needed) {
      setBusy(false)
      return
    }
    let current = true
    setBusy(true)
    setError('')
    api<Discovery>(refresh ? 'library?refresh=1' : 'library')
      .then((data) => {
        if (current && data.targetId === target) setLoaded(data)
      })
      .catch((e) => {
        if (current) setError(e.message)
      })
      .finally(() => {
        if (current) setBusy(false)
      })
    return () => {
      current = false
    }
  }, [target, firmware, needed, refresh])
  const data = loaded?.targetId === target ? loaded : undefined
  const items = useMemo(() => {
    const allEffects: Effect[] = [
      ...effects.map((e) => ({
        ...e,
        unavailable: data?.missingEffects.includes(e.id),
        matrix: data?.matrixEffects.includes(e.id),
      })),
      ...(data?.extraEffects ?? []),
    ]
    const allPalettes: Palette[] = [
      ...palettes.map((p) => ({ ...p, unavailable: data?.missingPalettes.includes(p.id) })),
      ...(data?.extraPalettes ?? []),
    ]
    const visibleEffects = allEffects.filter((e) => shown(e, prefs?.effects))
    const visiblePalettes = allPalettes.filter((p) => shown(p, prefs?.palettes))
    const entries = visibleEffects.map((e) => ({ name: e.name, look: makeLook(e, allPalettes) }))
    const previews = new Map(entries.map(({ look }) => [look.fx, { ...look, bri: 100 }]))
    return { allEffects, allPalettes, visibleEffects, visiblePalettes, entries, previews }
  }, [data, prefs])
  return {
    ...items,
    paletteStops: data?.paletteStops,
    gamma: data?.gamma,
    busy: !!target && busy,
    warning: !target ? 'Connect WLED to discover more effects and palettes.' : error || data?.warning,
    refresh: target ? () => setRefresh((n) => n + 1) : undefined,
  }
}
export type Library = ReturnType<typeof useLibrary>
