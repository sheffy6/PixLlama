import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  GripVertical,
  Minus,
  Pipette,
  Plus,
  Repeat2,
  SlidersHorizontal,
  Sun,
  Trash2,
  Undo2,
} from 'lucide-react'
import { Range } from './components'
import { nativePattern, repeatSize } from './pattern.mjs'
import type { Block, Pattern } from './model'
import { reordered, useGroupDrag } from './useGroupDrag'
import './patterns.css'

const red = '#f71932',
  warm = '#ffd693',
  green = '#00bc55',
  gold = '#ffad18',
  white = '#fff4df',
  off = '#000000'
const colors = [
  ['Red', red],
  ['Orange', '#ff6418'],
  ['Gold', gold],
  ['Warm white', warm],
  ['White', white],
  ['Ice blue', '#8ddfff'],
  ['Green', green],
  ['Teal', '#00dec6'],
  ['Blue', '#275aff'],
  ['Violet', '#9647ff'],
  ['Pink', '#ff4998'],
  ['Off', off],
]
const block = (color: string, length: number): Block => ({ color, length })
export const starters = [
  { name: 'Candy cane', blocks: [block(red, 3), block(white, 3)] },
  { name: 'Holiday lights', blocks: [block(red, 2), block(green, 2), block(gold, 2)] },
  { name: 'Downlights', blocks: [block(warm, 1), block(off, 5)] },
  {
    name: 'Winter frost',
    blocks: [block('#275aff', 3), block('#8ddfff', 2), block(white, 1), block('#8ddfff', 2)],
  },
]
const swatch = (color: string) => ({ '--lamp': color }) as CSSProperties
const label = (color: string) => colors.find(([, c]) => color === c)?.[0] || color.toUpperCase()
const round = (value: number) => Number(value.toFixed(2))
const units = ['LEDs', 'Inches', 'Feet'] as const
type Unit = (typeof units)[number]

type Props = {
  live: boolean
  pattern: Pattern
  count: number
  pitch?: number
  sceneActions: ReactNode
  change: (next: Pattern) => void
  preview: (blocks: Block[] | null) => void
  compact?: boolean
}
export function PatternBuilder({
  pattern,
  live,
  count,
  pitch,
  sceneActions,
  change,
  compact,
  preview,
}: Props) {
  const [selection, select] = useState(0)
  const [unit, setUnit] = useState<Unit>('LEDs')
  const [draft, setDraft] = useState<string | null>(null)
  const [history, setHistory] = useState<{ blocks: Block[]; selection: number }[]>([])
  const { blocks } = pattern
  const index = Math.min(blocks.length - 1, selection)
  const { rail, drag, start, update, cancel, transform, ignoreClick } = useGroupDrag(
    blocks,
    index,
    compact,
    move,
    preview,
  )
  const strip = drag ? reordered(blocks, drag.from, drag.to) : blocks
  const current = blocks[index]
  const size = repeatSize(blocks)
  const max = Math.max(1, count - size + current.length)
  const factor = unit === 'LEDs' || !pitch ? 1 : unit === 'Inches' ? pitch : pitch / 12
  const repeats = Math.floor(count / size)
  const [limit, setLimit] = useState(() => (matchMedia('(max-width:600px)').matches ? 24 : 48))
  useEffect(() => {
    const small = matchMedia('(max-width:600px)')
    function resize() {
      setLimit(small.matches ? 24 : 48)
    }
    small.addEventListener('change', resize)
    return () => small.removeEventListener('change', resize)
  }, [])
  const shown = Math.min(limit, count)
  const lamps = Array.from({ length: shown }, (_, i) => {
    let offset = i % size
    let group = 0
    while (offset >= strip[group].length) {
      offset -= strip[group].length
      group++
    }
    return group
  })
  function commit(next: Block[], selected = index, starter = false) {
    if (repeatSize(next) > count || !next.length) return
    if (
      next.length === blocks.length &&
      next.every((b, i) => b.color === blocks[i].color && b.length === blocks[i].length)
    ) {
      select(selected)
      if (starter && live) change(pattern)
      return
    }
    setHistory((h) => [...h.slice(-39), { blocks, selection: index }])
    select(selected)
    change({ ...pattern, blocks: next })
  }
  function replace(patch: Partial<Block>) {
    const b = { ...current, ...patch }
    if (b.color === current.color && b.length === current.length) return
    commit(blocks.map((v, i) => (i === index ? b : v)))
  }
  function move(from: number, to: number) {
    if (to < 0 || to >= blocks.length || from === to) return
    commit(reordered(blocks, from, to), to)
    const track = rail.current
    if (track?.contains(document.activeElement)) {
      const target = track.children[to] as HTMLButtonElement
      target.focus({ preventScroll: true })
    }
  }
  function add(duplicate: boolean) {
    const next = blocks.slice()
    const color =
      [green, gold, red, white, '#275aff', warm].find((c) => !blocks.some((b) => b.color === c)) || white
    next.splice(
      index + 1,
      0,
      duplicate ? { ...current } : block(color, Math.min(current.length, count - size)),
    )
    commit(next, index + 1)
  }
  function finish() {
    if (draft === null) return
    const n = Number(draft.replace(',', '.'))
    setDraft(null)
    if (Number.isFinite(n) && n > 0)
      replace({ length: Math.min(max, Math.max(1, Math.round(n / factor))) })
  }
  const hint = nativePattern(blocks) === null ? 'Per-LED pattern' : 'Native WLED'
  return (
    <>
      {!compact && (
        <section className="composer" aria-label="Pattern builder">
          <div className="row between">
            <h2>Pattern builder</h2>
            <button
              className="undo-pattern"
              disabled={!history.length}
              onClick={() => {
                const prev = history.at(-1)!
                setHistory(history.slice(0, -1))
                select(prev.selection)
                change({ ...pattern, blocks: prev.blocks })
              }}
            >
              <Undo2 /> Undo
            </button>
          </div>
          <div className="starter-list">
            {starters.map((s) => (
              <button
                key={s.name}
                disabled={repeatSize(s.blocks) > count}
                aria-pressed={JSON.stringify(s.blocks) === JSON.stringify(blocks)}
                onClick={() => commit(s.blocks, 0, true)}
              >
                <span className="starter-swatches">
                  {s.blocks.map((b, i) => (
                    <i key={i} style={swatch(b.color)} />
                  ))}
                </span>
                {s.name}
              </button>
            ))}
          </div>
          <div className="sequence">
            <div className="row between repeat-heading">
              <strong className="row">
                <Repeat2 />
                Repeat every {size} {size === 1 ? 'LED' : 'LEDs'}
                {pitch ? ' · ' + round(size * pitch) + ' in' : ''}
              </strong>
              <small>
                {repeats} full {repeats === 1 ? 'repeat' : 'repeats'}
                {count % size ? ' + ' + (count % size) + (count % size === 1 ? ' LED' : ' LEDs') : ''}
              </small>
            </div>
            <button
              className="lamp-line"
              aria-label={'First ' + shown + ' LEDs. Select a group'}
              title="Tap an LED to select its group"
              onClick={(e) => {
                if (e.detail === 0) {
                  select((index + 1) % blocks.length)
                  return
                }
                const rect = e.currentTarget.firstElementChild!.getBoundingClientRect()
                const position = Math.floor(((e.clientX - rect.left) * shown) / rect.width)
                select(lamps[Math.max(0, Math.min(shown - 1, position))])
              }}
            >
              <span>
                {lamps.map((j, i) => (
                  <i
                    key={i}
                    className={
                      (strip[j].color === off ? 'unlit ' : '') +
                      (j === (drag?.to ?? index) ? 'selected' : '')
                    }
                    style={swatch(strip[j].color)}
                  />
                ))}
              </span>
            </button>
            <div className="block-row">
              <div className={'block-rail' + (drag ? ' sorting' : '')} ref={rail}>
                {blocks.map((b, i) => (
                  <button
                    key={i}
                    className={drag?.from === i ? 'dragging' : undefined}
                    title={
                      blocks.length > 1 ? 'Drag to reorder or use Alt + left or right arrow' : undefined
                    }
                    aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                    onPointerDown={(e) => start(e, i)}
                    onPointerMove={(e) => update(e, false)}
                    onPointerUp={(e) => update(e, true)}
                    onPointerCancel={cancel}
                    onLostPointerCapture={cancel}
                    onKeyDown={(e) => {
                      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                        e.preventDefault()
                        if (!drag) move(i, i + (e.key === 'ArrowLeft' ? -1 : 1))
                      }
                    }}
                    onClick={(e) => {
                      if (!e.detail || !ignoreClick.current) select(i)
                    }}
                    aria-pressed={i === index}
                    aria-label={
                      'Group ' +
                      (i + 1) +
                      ', ' +
                      label(b.color) +
                      ', ' +
                      b.length +
                      (b.length === 1 ? ' LED' : ' LEDs')
                    }
                    style={{ ...swatch(b.color), transform: transform(i) }}
                  >
                    <span className="group-grip" aria-hidden="true">
                      {blocks.length > 1 && <GripVertical />}
                      <i />
                    </span>
                    {label(b.color)}
                    <b>×{b.length}</b>
                  </button>
                ))}
                {drag && (
                  <span
                    className="drop-slot"
                    aria-hidden="true"
                    style={{ left: drag.left, width: drag.width }}
                  />
                )}
              </div>
              <button
                className="outline add-group"
                aria-label="Add group"
                title="Add group"
                disabled={size >= count || blocks.length >= 32}
                onClick={() => add(false)}
              >
                <Plus />
                <span>Add group</span>
              </button>
            </div>
          </div>
        </section>
      )}
      <aside className="pattern-panel">
        <div className="row between">
          <h2 className="row">
            <SlidersHorizontal />
            Group {index + 1}
          </h2>
          <div className="row group-actions">
            <button
              className="icon"
              title="Move left"
              aria-label="Move left"
              disabled={index === 0}
              onClick={() => move(index, index - 1)}
            >
              <ArrowLeft />
            </button>
            <button
              className="icon"
              title="Move right"
              aria-label="Move right"
              disabled={index === blocks.length - 1}
              onClick={() => move(index, index + 1)}
            >
              <ArrowRight />
            </button>
            <button
              className="icon"
              title="Duplicate group"
              aria-label="Duplicate group"
              disabled={blocks.length >= 32 || current.length + size > count}
              onClick={() => add(true)}
            >
              <Copy />
            </button>
            <button
              className="icon"
              title="Remove group"
              aria-label="Remove group"
              disabled={blocks.length === 1}
              onClick={() =>
                commit(
                  blocks.filter((_, i) => i !== index),
                  Math.min(index, blocks.length - 2),
                )
              }
            >
              <Trash2 />
            </button>
          </div>
        </div>
        <div className="pattern-colors">
          <div className="row between">
            <span className="label">Color</span>
            <label className="custom-color">
              <Pipette />
              {label(current.color)}
              <input
                type="color"
                aria-label="Custom color"
                value={current.color}
                onChange={(e) => replace({ color: e.target.value })}
              />
            </label>
          </div>
          <div className="color-grid">
            {colors.map(([name, color]) => (
              <button
                key={name}
                title={name === 'Off' ? 'Off · unlit gap' : name}
                aria-label={name}
                aria-pressed={current.color === color}
                onClick={() => replace({ color })}
                style={swatch(color)}
              >
                {color === off ? 'Off' : current.color === color ? <Check /> : null}
              </button>
            ))}
          </div>
        </div>
        <div className="row between length-heading">
          <span className="label">Group size</span>
          {pitch && (
            <div className="row units">
              {units.map((u) => (
                <button key={u} onClick={() => setUnit(u)} aria-pressed={unit === u}>
                  {u}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="stepper">
          <button
            aria-label="One fewer LED"
            disabled={current.length === 1}
            onClick={() => replace({ length: current.length - 1 })}
          >
            <Minus />
          </button>
          <input
            aria-label="Group size"
            inputMode="decimal"
            type="text"
            value={draft ?? round(current.length * factor)}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={finish}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
              if (e.key === 'Escape') {
                setDraft(null)
              }
            }}
          />
          <button
            aria-label="One more LED"
            disabled={current.length === max}
            onClick={() => replace({ length: current.length + 1 })}
          >
            <Plus />
          </button>
        </div>
        <div className="length-note">
          {current.length} {current.length === 1 ? 'LED' : 'LEDs'}
          {pitch
            ? ' · ' +
              round(current.length * pitch) +
              ' in · ' +
              round((current.length * pitch) / 12) +
              ' ft'
            : ''}
        </div>
        <Range
          title="Brightness"
          min={1}
          icon={<Sun />}
          value={pattern.bri}
          change={(bri) => change({ ...pattern, bri })}
        />
        {sceneActions}
        <div className="pattern-output">
          {hint} · {count} LEDs
        </div>
      </aside>
    </>
  )
}
