import { useState, useRef, type PointerEvent } from 'react'
import { ArrowLeftRight, Camera, Check, Undo2, Trash2, Plus, Minus, Sun, ImagePlus } from 'lucide-react'
import { sample, type Layout, type Point } from './model'
import { Modal, Range } from './components'

// Decode in the browser to respect EXIF rotation, discard metadata and keep
// only a scaled JPEG in the local studio.
async function readPhoto(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, 2160 / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(img.naturalWidth * scale)
    canvas.height = Math.round(img.naturalHeight * scale)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    const data = canvas.toDataURL('image/jpeg', 0.88)
    if (!data.startsWith('data:image/jpeg;')) throw Error()
    return data
  } finally {
    URL.revokeObjectURL(url)
  }
}

type Drag = { id: number; x: number; y: number; line: number; index: number; before: Point[][] }
type Props = {
  layout: Layout
  count: number
  close: () => void
  commit: (d: Layout) => Promise<void>
  upload: boolean
}
export function Editor({ layout, count, close, commit, upload }: Props) {
  const [draft, setDraft] = useState(layout)
  const [history, setHistory] = useState<Point[][][]>([])
  const [message, setMessage] = useState('')
  const [zoom, setZoom] = useState(1)
  const [pending, setPending] = useState(false)
  const [prompt, setPrompt] = useState(upload)
  const drag = useRef<Drag | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const { paths, photo, shade } = draft
  const [pitch, setPitch] = useState(String(layout.pitchInches ?? ''))
  const pitchInches = pitch === '' ? undefined : Number(pitch)
  const validPitch = pitchInches === undefined || (pitchInches > 0 && pitchInches <= 120)
  // Each separate run has one fewer center-to-center interval than lamps.
  const span = Math.round(Math.max(0, count - paths.length) * (pitchInches ?? 0))
  const spanFeet = Math.floor(span / 12)
  const spanInches = span % 12
  const spanText =
    spanFeet && spanInches
      ? `${spanFeet} ft ${spanInches} in`
      : spanFeet
        ? `${spanFeet} ft`
        : `${spanInches} in`
  const last = paths.at(-1)
  const valid =
    paths.length > 0 &&
    paths.every(
      (line) => line.length >= 2 && line.some((p) => p[0] !== line[0][0] || p[1] !== line[0][1]),
    )
  function remember(before: Point[][]) {
    setHistory((h) => [...h.slice(-99), before])
  }
  function update(next: Point[][]) {
    remember(paths)
    setDraft({ ...draft, paths: next })
    setMessage('')
  }
  function reset(next: Layout) {
    setDraft(next)
    setZoom(1)
    setMessage('')
    setHistory([])
    setPrompt(false)
  }
  async function uploadPhoto(file: File) {
    setPending(true)
    try {
      reset({ photo: await readPhoto(file), paths: [], shade: 28 })
    } catch {
      setMessage('Couldn’t open that photo. Try a JPEG or PNG.')
    } finally {
      setPending(false)
    }
  }
  function position(e: PointerEvent<HTMLDivElement>): Point {
    const r = e.currentTarget.getBoundingClientRect()
    return [
      Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    ]
  }
  function begin(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0) return
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-line]')
    const line = target ? Number(target.dataset.line) : -1
    // A tap on the image adds a point. A drag on the image scrolls when zoomed.
    if (target) e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      line,
      index: target ? Number(target.dataset.index) : -1,
      before: paths,
    }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId || d.line < 0) return
    const next = d.before.map((line) => line.slice())
    next[d.line][d.index] = position(e)
    setDraft({ ...draft, paths: next })
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    drag.current = null
    if (!d || d.id !== e.pointerId) return
    if (d.line >= 0) {
      if (paths !== d.before) remember(d.before)
    } else if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) {
      update([...paths.slice(0, -1), [...(last || []), position(e)]])
    }
  }
  return (
    <Modal
      title={prompt ? 'House photo' : 'Edit layout'}
      close={pending ? () => {} : close}
      kind={prompt ? '' : 'editor'}
    >
      <input
        hidden
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Choose house photo"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) uploadPhoto(file)
          e.target.value = ''
        }}
      />
      {prompt ? (
        <div className="upload">
          <p>Choose a straight-on photo with the roofline in view. Dusk works especially well.</p>
          <button
            className="drop"
            disabled={pending}
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const file = e.dataTransfer.files[0]
              if (file) uploadPhoto(file)
            }}
          >
            <ImagePlus />
            {pending ? 'Opening photo…' : 'Choose photo'}
            <small>From your photo library or files</small>
          </button>
          <p className="note">
            Saving stores a resized copy in PixLlama and updates the layout on paired devices.
          </p>
          {photo && (
            <button className="outline" onClick={() => reset(sample)}>
              Use sample house
            </button>
          )}
        </div>
      ) : (
        <>
          <p>
            Tap corners in wiring order, starting at the first light. Drag points to adjust. Start a new
            run to skip a gap.
          </p>
          <div className="trace-scroll">
            <div className="trace-wrap" style={{ width: zoom * 100 + '%' }}>
              <div
                className="trace"
                style={{ '--zoom': zoom } as React.CSSProperties}
                onPointerDown={begin}
                onPointerMove={move}
                onPointerUp={finish}
                onPointerCancel={() => {
                  drag.current = null
                }}
              >
                <img
                  draggable={false}
                  style={{ filter: 'brightness(' + (1 - shade / 100) + ')' }}
                  src={photo || '/sample-house.png'}
                  alt="Trace lights on the roofline"
                />
                <svg viewBox="0 0 1 1" preserveAspectRatio="none">
                  {paths.map((path, i) => (
                    <polyline fill="none" key={i} points={path.map((p) => p.join(',')).join(' ')} />
                  ))}
                </svg>
                {paths.map((path, i) =>
                  path.map(([x, y], j) => (
                    <span
                      key={i + '-' + j}
                      data-line={i}
                      data-index={j}
                      style={{ left: x * 100 + '%', top: y * 100 + '%' }}
                    >
                      {j === 0 ? i + 1 : ''}
                    </span>
                  )),
                )}
              </div>
            </div>
          </div>
          <div className="row tools">
            <button
              disabled={!history.length}
              onClick={() => {
                setDraft({ ...draft, paths: history.at(-1)! })
                setHistory(history.slice(0, -1))
              }}
            >
              <Undo2 />
              Undo
            </button>
            <button disabled={!last || last.length < 2} onClick={() => update([...paths, []])}>
              <Plus />
              New run
            </button>
            <button disabled={!paths.length} onClick={() => update([])}>
              <Trash2 />
              Clear
            </button>
            <div className="spacer" />
            <button aria-label="Zoom out" disabled={zoom === 1} onClick={() => setZoom(zoom - 1)}>
              <Minus />
            </button>
            <button aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom(zoom + 1)}>
              <Plus />
            </button>
          </div>
          <div className="editor-options">
            <Range
              title="Darken photo"
              value={shade}
              max={85}
              icon={<Sun />}
              change={(shade) => setDraft({ ...draft, shade })}
            />
            <div className="row wiring">
              <label>
                Spacing
                <input
                  aria-label="LED spacing in inches"
                  type="text"
                  placeholder="—"
                  inputMode="decimal"
                  value={pitch}
                  maxLength={6}
                  onChange={(e) => setPitch(e.target.value.replace(',', '.'))}
                />
                in
              </label>
              <button
                className="outline"
                disabled={!valid}
                title="Swap the first and last lights in the preview"
                onClick={() =>
                  update(
                    paths
                      .slice()
                      .reverse()
                      .map((line) => line.slice().reverse()),
                  )
                }
              >
                <ArrowLeftRight />
                Reverse
              </button>
            </div>
          </div>
          <div className="note dimensions" aria-live="polite">
            {!validPitch ? (
              'Enter a spacing greater than 0 and up to 120 inches.'
            ) : !valid ? (
              'Place at least two points per run.'
            ) : (
              <>
                {paths.length} {paths.length === 1 ? 'run' : 'runs'} · {count} LEDs
                {pitchInches && (
                  <>
                    {' '}
                    · About {spanText}
                    {paths.length > 1 ? ' excluding gaps' : ''}
                  </>
                )}
              </>
            )}
          </div>
          <div className="row between modal-actions">
            <button className="outline" onClick={() => setPrompt(true)}>
              <Camera />
              Change photo
            </button>
            <button
              className="primary"
              disabled={pending || !valid || !validPitch}
              onClick={async () => {
                setPending(true)
                try {
                  await commit({ ...draft, pitchInches })
                } catch (e) {
                  setMessage((e as Error).message)
                  setPending(false)
                }
              }}
            >
              <Check />
              Save layout
            </button>
          </div>
        </>
      )}
      {message && <p role="alert">{message}</p>}
    </Modal>
  )
}
