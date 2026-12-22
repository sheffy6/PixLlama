import { useEffect, useRef, type ReactNode, type CSSProperties } from 'react'
import {
  X,
  Check,
  ChevronDown,
  Sun,
  Gauge,
  Sparkles,
  Bookmark,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react'
import { effectOf, paletteOf, palettes, defaults, type Look } from './model'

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
          {max === 256 ? (value === 1 ? ' LED' : ' LEDs') : '%'}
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
function Swatch({ colors }: { colors: string[] }) {
  return (
    <span className="swatch" aria-hidden>
      {colors.map((c, i) => (
        <i key={i} style={{ background: c }} />
      ))}
    </span>
  )
}
export function Settings({
  look,
  setLook,
  save,
  openPalette,
}: {
  look: Look
  setLook: (l: Look) => void
  save: () => void
  openPalette: () => void
}) {
  const effect = effectOf(look.fx)
  const pal = paletteOf(look.pal)
  const colorCount = effect.colors?.length || (look.pal === 2 ? 1 : look.pal === 5 ? 3 : 0)
  const colors = look.colors.slice(0, colorCount)
  const pattern = look.fx === 83 ? { min: 1, max: 256 } : {}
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
          onClick={() => setLook(defaults(look.fx))}
        >
          <RotateCcw />
        </button>
      </div>
      <p className="description">{effect.description}</p>
      <div className="settings">
        {pal && look.fx !== 9 && (
          <div className="palette">
            <div className="label">Color palette</div>
            <button
              className="outline between"
              onClick={openPalette}
              aria-label={'Color palette, ' + pal.label}
            >
              <span className="row">
                <Swatch colors={colorCount ? colors : pal.colors} />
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
              {colors.map((color, i) => (
                <label key={i}>
                  <i style={{ background: color }} />
                  {colorCount === 1
                    ? color.toUpperCase()
                    : look.fx === 28
                      ? ['Lead', 'Base', 'Tail'][i]
                      : 'Color ' + (i + 1)}
                  <input
                    type="color"
                    aria-label={
                      colorCount === 1
                        ? 'Light color'
                        : look.fx === 28
                          ? ['Lead', 'Base', 'Tail'][i]
                          : 'Color ' + (i + 1)
                    }
                    value={color}
                    onChange={(e) => {
                      const next = [...look.colors]
                      next[i] = e.target.value
                      setLook({ ...look, colors: next })
                    }}
                  />
                </label>
              ))}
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
        {look.fx !== 0 && (
          <Range
            title={look.fx === 83 ? 'First color size' : look.fx === 74 ? 'Fade speed' : 'Speed'}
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
      </div>
      <button className="outline save" onClick={save}>
        <Bookmark />
        Save scene
      </button>
    </aside>
  )
}

export function Palettes({
  look,
  choose,
  close,
}: {
  look: Look
  choose: (look: Look) => void
  close: () => void
}) {
  return (
    <Modal title="Color palette" close={close}>
      <div className="palette-list">
        {palettes.map((p) => (
          <button
            className={'between ' + (p.id === look.pal ? 'chosen' : '')}
            key={p.id}
            onClick={() => {
              const next = defaults(look.fx).colors
              if (p.id === 5 || p.id === 2) next.splice(0, p.colors.length, ...p.colors)
              choose({ ...look, pal: p.id, colors: next })
              close()
            }}
          >
            <span className="row">
              <Swatch colors={p.colors} />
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
