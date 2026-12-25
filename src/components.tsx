import { useState, useEffect, useRef, type ReactNode, type CSSProperties } from 'react'
import {
  X,
  Check,
  ChevronDown,
  Sun,
  Gauge,
  Sparkles,
  RotateCcw,
  SlidersHorizontal,
  LibraryBig,
  Search,
} from 'lucide-react'
import type { Look, Effect, Palette } from './model'
import { resolvePalette, makeLook, paletteSlots, withPalette } from './library'

export function Brand() {
  return (
    <span className="brand">
      <img src="/mark.svg" width="40" height="40" alt="" />
      <span>PixLlama</span>
    </span>
  )
}

export function Modal({
  title,
  children,
  close,
  kind = '',
}: {
  title: string
  children: ReactNode
  close: () => void
  kind?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      d.close()
      document.body.style.overflow = previous
    }
  }, [])
  return (
    <dialog
      className={kind}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        // Keep Escape inside the top dialog, including portaled confirmations.
        e.stopPropagation()
        close()
      }}
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-inner">
        <div className="row between modal-title">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Range({
  title,
  icon,
  value,
  change,
  min = 0,
  max = 100,
  disabled = false,
  commit,
  cancel,
}: {
  title: string
  icon: ReactNode
  value: number
  change: (v: number) => void
  min?: number
  max?: number
  disabled?: boolean
  commit?: () => void
  cancel?: () => void
}) {
  return (
    <label className="range">
      <span className="row between">
        <span className="row">
          {icon}
          {title}
        </span>
        <span className="value">
          {value}
          {max === 256 ? (value === 1 ? ' LED' : ' LEDs') : max === 100 ? '%' : ''}
        </span>
      </span>
      <input
        type="range"
        aria-label={title}
        disabled={disabled}
        min={min}
        max={max}
        value={value}
        onChange={(e) => change(+e.target.value)}
        onPointerUp={commit}
        onPointerCancel={cancel}
        onBlur={cancel}
        onKeyUp={commit}
        style={{ '--filled': ((value - min) / (max - min)) * 100 + '%' } as CSSProperties}
      />
    </label>
  )
}
export function Swatch({ colors }: { colors: string[] }) {
  if (!colors.length) return <span className="swatch variable" aria-hidden />
  return (
    <span className="swatch" aria-hidden>
      {colors.map((c, i) => (
        <i key={i} style={{ background: c }} />
      ))}
    </span>
  )
}
export function Settings({
  effect,
  bank,
  look,
  setLook,
  sceneActions,
  openPalette,
}: {
  look: Look
  effect: Effect
  bank: Palette[]
  setLook: (l: Look) => void
  sceneActions: ReactNode
  openPalette: () => void
}) {
  const meta = effect.meta
  const pal = resolvePalette(look, bank)
  const slots = paletteSlots(look.pal)
  const colorLabels = look.colors.map(
    (_, i) =>
      meta?.colors[i] ||
      (i < (effect.colors?.length || 0) || i < slots
        ? !look.native && look.fx === 28
          ? ['Lead', 'Base', 'Tail'][i]
          : 'Color ' + (i + 1)
        : ''),
  )
  const colorCount = colorLabels.filter(Boolean).length
  const pattern = look.native ? { max: 255 } : look.fx === 83 ? { min: 1, max: 256 } : {}
  const speed = look.native
    ? meta?.labels[0]
    : look.fx === 0
      ? ''
      : look.fx === 83
        ? 'First color size'
        : look.fx === 74
          ? 'Fade speed'
          : 'Speed'
  return (
    <aside>
      <div className="row between">
        <h2 className="row">
          <SlidersHorizontal />
          {effect.name}
        </h2>
        <button
          title="Reset effect settings"
          aria-label="Reset effect settings"
          className="icon"
          disabled={!!effect.unavailable}
          onClick={() => setLook(makeLook(effect, bank))}
        >
          <RotateCcw />
        </button>
      </div>
      <p className="description">{effect.description}</p>
      <div className="settings">
        {(look.native ? meta?.palette : effect.pal !== 0 && look.fx !== 9) && (
          <div className="palette">
            <div className="label">Color palette</div>
            <button
              className="outline between"
              onClick={openPalette}
              aria-label={'Color palette, ' + pal.label}
            >
              <span className="row">
                <Swatch colors={slots ? look.colors.slice(0, slots) : (look.swatches ?? pal.colors)} />
                {pal.label}
              </span>
              <ChevronDown />
            </button>
          </div>
        )}
        {colorCount > 0 && (
          <div>
            <div className="label">{colorCount === 1 ? 'Light color' : 'Light colors'}</div>
            <div className="colors">
              {look.colors.map(
                (color, i) =>
                  colorLabels[i] && (
                    <label key={i}>
                      <i style={{ background: color }} />
                      {colorCount === 1 && !look.native ? color.toUpperCase() : colorLabels[i]}
                      <input
                        type="color"
                        aria-label={colorCount === 1 && !look.native ? 'Light color' : colorLabels[i]}
                        value={color}
                        onChange={(e) => {
                          const next = [...look.colors]
                          next[i] = e.target.value
                          setLook({ ...look, colors: next })
                        }}
                      />
                    </label>
                  ),
              )}
            </div>
          </div>
        )}
        <Range
          title="Brightness"
          icon={<Sun />}
          min={1}
          value={look.bri}
          change={(bri) => setLook({ ...look, bri })}
        />
        {speed && (
          <Range
            title={speed}
            icon={<Gauge />}
            {...pattern}
            value={look.sx}
            change={(sx) => setLook({ ...look, sx })}
          />
        )}
        {effect.secondary && (
          <Range
            title={effect.secondary}
            icon={<Sparkles />}
            {...pattern}
            value={look.ix}
            change={(ix) => setLook({ ...look, ix })}
          />
        )}
        {look.options && meta && <NativeOptions look={look} labels={meta.labels} change={setLook} />}
      </div>
      {sceneActions}
    </aside>
  )
}

function NativeOptions({
  look,
  labels,
  change,
}: {
  look: Look
  labels: string[]
  change: (look: Look) => void
}) {
  const options = look.options!
  const edit = (key: keyof typeof options, value: number | boolean) =>
    change({ ...look, options: { ...options, [key]: value } })
  return (
    <>
      {(['c1', 'c2', 'c3'] as const).map(
        (key, i) =>
          labels[i + 2] && (
            <Range
              key={key}
              icon={<SlidersHorizontal />}
              title={labels[i + 2]}
              value={options[key]}
              max={key === 'c3' ? 31 : 255}
              change={(v) => edit(key, v)}
            />
          ),
      )}
      {(['o1', 'o2', 'o3'] as const).map(
        (key, i) =>
          labels[i + 5] && (
            <label className="row between native-option" key={key}>
              {labels[i + 5]}
              <input
                type="checkbox"
                checked={options[key]}
                onChange={(e) => edit(key, e.target.checked)}
              />
            </label>
          ),
      )}
    </>
  )
}

export function Palettes({
  look,
  choose,
  close,
  palettes,
  manage,
}: {
  look: Look
  choose: (look: Look) => void
  close: () => void
  palettes: Palette[]
  manage: () => void
}) {
  const [query, setQuery] = useState('')
  const options = palettes.filter((p) =>
    (p.label + ' ' + p.name).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <Modal title="Color palette" kind="palette-picker" close={close}>
      <button className="outline" onClick={manage}>
        <LibraryBig />
        Manage palettes
      </button>
      {palettes.length > 15 && (
        <div className="search">
          <Search />
          <input
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            aria-label="Search palettes"
            placeholder="Search palettes"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="icon" aria-label="Clear search" onClick={() => setQuery('')}>
              <X />
            </button>
          )}
        </div>
      )}
      <div className="palette-list">
        {!options.length && (
          <p>{query ? 'No matching palettes.' : 'Choose palettes to show in the Effect Library.'}</p>
        )}
        {options.map((p) => (
          <button
            className={'between ' + (p.id === look.pal ? 'chosen' : '')}
            key={p.id}
            onClick={() => {
              choose(withPalette(look, p))
              close()
            }}
          >
            <span className="row">
              <Swatch
                colors={
                  paletteSlots(p.id)
                    ? withPalette(look, p).colors.slice(0, paletteSlots(p.id))
                    : p.colors
                }
              />
              {p.label}
            </span>
            {p.id === look.pal ? (
              <Check />
            ) : p.name !== p.label && !p.name.startsWith('*') ? (
              <small>{p.name}</small>
            ) : null}
          </button>
        ))}
      </div>
    </Modal>
  )
}
