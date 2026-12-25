import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Copy,
  Download,
  GripVertical,
  ListMusic,
  Pause,
  Play,
  Plus,
  Radio,
  Save,
  Trash2,
} from 'lucide-react'
import { storageWarning, useTabDraft } from './drafts'
import { Modal } from './components'
import { plan, usePreviews } from './preview'
import { Lights, Photo } from './Lights'
import { starters } from './PatternBuilder'
import { reordered, useGroupDrag } from './useGroupDrag'
import { nativePattern } from './pattern.mjs'
import {
  api,
  ApiError,
  type Studio,
  type Controller,
  type Design,
  type Show,
  type Cue,
  type Layout,
} from './model'
import { PlaybackBar, type ShowPlayer } from './useShowPlayer'
import './shows.css'

type Entry = { name: string; look: Design }
type Imported = { source: number; list: Show; skipped: string[]; notes: string[] }
type Field = 'seconds' | 'fade'
type DraftCue = Cue & { input?: Partial<Record<Field, string>> }
type Draft = Omit<Show, 'id' | 'cues'> & { cues: DraftCue[] }
type Baseline = Readonly<{ id: string; content: string }>
type Backup = { list: Draft; baseline?: Baseline; index: number }
type Mutation = 'save' | 'copy' | 'delete'
type Refresh = Mutation | 'PLAYBACK_CHANGED' | 'PLAYLIST_ACTIVE'
type Recovery = { reason: Refresh; failed?: boolean }

function playbackConflict(reason: Refresh | 'reload') {
  return reason === 'PLAYBACK_CHANGED' || reason === 'PLAYLIST_ACTIVE'
}

// Snapshot the saved JSON independently of both the editable cues and future
// studio responses. Object key order is immaterial, cue and color order matter.
function snapshot(list: Show) {
  return JSON.stringify(list, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  )
}

export type PlaylistView = 'playlists' | 'playlistEditor' | 'playlistImport'
type Props = {
  view: PlaylistView
  navigate: (view: PlaylistView) => void
  allEffects: Entry[]
  studio: Studio
  controller?: Controller
  layout: Layout
  player: ShowPlayer
  close: () => void
  save: (next: Studio) => void
  current: Entry
}
const empty: Show = { name: '', cues: [], repeats: 0 }
const patterns = starters.map((s) => ({ name: s.name, look: { blocks: s.blocks, bri: 80 } }))
const total = (cues: Cue[], end = cues.length) =>
  cues.slice(0, end).reduce((n, c) => n + Math.round(c.seconds * 10), 0) / 10
function fmt(seconds: number) {
  const tenths = Math.round(seconds * 10)
  return (
    Math.floor(tenths / 600) +
    ':' +
    String(Math.floor(tenths / 10) % 60).padStart(2, '0') +
    (tenths % 10 ? '.' + (tenths % 10) : '')
  )
}
function duration(cues: Cue[]) {
  const seconds = total(cues)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = Math.round((seconds % 60) * 10) / 10
  return [hours && hours + ' hr', minutes && minutes + ' min', rest && rest + ' sec']
    .filter(Boolean)
    .join(' ')
}
const pixels = (look: Design) => 'blocks' in look && nativePattern(look.blocks) === null
const noPreview = () => {}
const Mini = memo(function Mini({ look }: { look: Design }) {
  return (
    <span className="cue-art">
      <Lights look={look} paused />
    </span>
  )
})

function Library({
  allEffects,
  scenes,
  current,
  add,
  full,
  back,
}: {
  allEffects: Entry[]
  scenes: Entry[]
  current: Entry
  add: (e: Entry) => void
  full: boolean
  back: () => void
}) {
  const [category, setCategory] = useState<'Scenes' | 'Effects' | 'Patterns'>(
    scenes.length ? 'Scenes' : 'Effects',
  )
  const [query, setQuery] = useState('')
  const entries = category === 'Effects' ? allEffects : category === 'Patterns' ? patterns : scenes
  const filtered = entries.filter((s) => s.name.toLowerCase().includes(query.toLowerCase().trim()))
  function choice(entry: Entry, i: number, label = entry.name) {
    return (
      <button key={i} aria-label={'Add ' + label} disabled={full} onClick={() => add(entry)}>
        <Mini look={entry.look} />
        <span>{label}</span>
        <Plus />
      </button>
    )
  }
  return (
    <div className="show-library">
      <div className="row between">
        <h3>Add scene</h3>
        <button className="compact-back" aria-label="Back to timeline" onClick={back}>
          <ArrowLeft />
          Timeline
        </button>
      </div>
      <div className="row show-tabs">
        {(['Scenes', 'Effects', 'Patterns'] as const).map((value) => (
          <button
            key={value}
            aria-pressed={category === value}
            onClick={() => {
              setCategory(value)
              setQuery('')
            }}
          >
            {value}
          </button>
        ))}
      </div>
      {entries.length > 6 && (
        <input
          type="search"
          placeholder="Search"
          aria-label="Filter designs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <div className="show-choices">
        {category === 'Scenes' && choice(current, -1, 'Current design')}
        {filtered.map((entry, i) => choice(entry, i))}
        {!filtered.length && (
          <p>
            {entries.length
              ? 'No matches.'
              : category === 'Effects'
                ? 'Choose effects to show in the Effect Library.'
                : 'Save a scene in PixLlama to see it here.'}
          </p>
        )}
      </div>
    </div>
  )
}

// Keep incomplete text with its cue, including through reorder, duplication
// and reload. Only send the validated numeric fields to the studio.
function parseTime(text: string, field: Field) {
  const raw = text.trim().replace(',', '.')
  const clock = field === 'seconds' && /^(\d{1,2}):([0-5]\d(?:\.\d)?)$/.exec(raw)
  const value = clock
    ? Number(clock[1]) * 60 + Number(clock[2])
    : /^(?:\d+(?:\.\d)?|\.\d)$/.test(raw)
      ? Number(raw)
      : NaN
  return value >= (field === 'seconds' ? 1 : 0) && value <= (field === 'seconds' ? 3600 : 30)
    ? Math.round(value * 10) / 10
    : undefined
}
function issue(cue: DraftCue): Field | undefined {
  for (const field of ['seconds', 'fade'] as const) {
    const text = cue.input?.[field]
    if (text !== undefined && parseTime(text, field) === undefined) return field
  }
  if (cue.fade > cue.seconds) return 'fade'
}

function Timing({
  field,
  cue,
  onChange,
}: {
  field: Field
  cue: DraftCue
  onChange: (field: Field, text: string) => void
}) {
  const text = cue.input?.[field] ?? String(cue[field])
  const invalid = issue(cue) === field
  return (
    <label>
      {field === 'seconds' ? 'Duration' : 'Fade in'}
      <span>
        <input
          aria-label={field === 'seconds' ? 'Duration in seconds' : 'Fade in seconds'}
          aria-invalid={invalid}
          aria-describedby={invalid ? 'playlist-save-info' : 'timing-help'}
          type="text"
          inputMode={field === 'seconds' ? 'text' : 'decimal'}
          enterKeyHint="done"
          value={text}
          onFocus={(e) => e.target.select()}
          onChange={(e) => onChange(field, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
        {!text.includes(':') && <span className="timing-unit">s</span>}
      </span>
    </label>
  )
}

export function PlaylistBuilder({
  view,
  navigate,
  allEffects,
  studio,
  controller,
  layout,
  player,
  close,
  save,
  current,
}: Props) {
  const saved = studio.playlists ?? []
  const editing = view === 'playlistEditor'
  const browsing = view === 'playlists'
  const { initial, store, failed } = useTabDraft<Backup>('playlist')
  const [list, setList] = useState<Draft>(initial?.list ?? empty)
  const [baseline, setBaseline] = useState<Baseline | undefined>(initial?.baseline)
  const id = baseline?.id
  const latest = saved.find((s) => s.id === id)
  const conflict = useMemo(
    () => !!baseline && (!latest || snapshot(latest) !== baseline.content),
    [baseline, latest],
  )
  const [recovery, setRecovery] = useState<Recovery>()
  const retry = recovery?.failed ? recovery.reason : undefined
  const [dirty, setDirty] = useState(!!initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState(initial ? 'Unsaved draft restored.' : '')
  useEffect(() => {
    if (!dirty) setNote('')
  }, [player.status.runId])
  const [imports, setImports] = useState<Imported[]>()
  const [library, setLibrary] = useState(false)
  const [time, setTime] = useState(() => (initial ? total(list.cues, initial.index) : 0))
  const [playing, setPlaying] = useState(false)
  const [pass, setPass] = useState(1)
  const { cues } = list
  const previewSettings = usePreviews()
  const length = total(cues)
  const editor = useRef<HTMLDivElement>(null)
  const navigation = useRef<HTMLButtonElement>(null)
  const title = useRef<HTMLInputElement>(null)
  const footer = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (editing && (conflict || recovery)) footer.current?.scrollIntoView({ block: 'nearest' })
  }, [editing, conflict, recovery])
  useLayoutEffect(() => {
    const dialog = editor.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
    if (!library) {
      navigation.current?.focus({ preventScroll: true })
      navigation.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [library, view])
  const position = cues.findIndex((_, i) => time < total(cues, i + 1))
  const index = position < 0 ? Math.max(0, cues.length - 1) : position
  useEffect(() => {
    store(dirty ? { list, baseline, index } : undefined)
  }, [dirty, list, baseline, index, store])
  const cue = cues[index]
  const invalid = cue && issue(cue) ? index : cues.findIndex((c) => issue(c) !== undefined)
  const previous = cues[index - 1] ?? (pass > 1 ? cues.at(-1) : undefined)
  const local = time - total(cues, index)
  const fading = previous && cue && !pixels(cue.look) && local < cue.fade && (local > 0 || playing)
  const full = cues.length >= 32
  const running = !!player.status.id
  const active = running && player.status.id === id
  const suspended = !!id && id === player.status.override?.playlistId
  const deleteReason = active
    ? 'Stop playback to delete this playlist.'
    : suspended
      ? 'End the scheduled override to delete this playlist.'
      : undefined
  const count = controller?.count ?? 300
  const [prompt, setPrompt] = useState<'delete' | 'reload' | 'close' | 'browse'>()
  const promptMessage =
    prompt === 'delete' ? 'Delete “' + latest?.name + '”?' : 'Discard unsaved playlist changes?'
  function confirmDiscard(action: 'close' | 'browse') {
    if (dirty) setPrompt(action)
    else if (action === 'close') close()
    else browse()
  }
  function exit() {
    if (busy) return
    setPlaying(false)
    if (prompt) setPrompt(undefined)
    else if (library) setLibrary(false)
    else confirmDiscard('close')
  }
  function browse(message = '') {
    setPlaying(false)
    setDirty(false)
    setRecovery(undefined)
    setNote(message)
    setError('')
    navigate('playlists')
  }
  function load(next: Show, imported = false) {
    const { id, ...draft } = next
    setBaseline(id && !imported ? { id, content: snapshot(next) } : undefined)
    setList(draft)
    setRecovery(undefined)
    setTime(0)
    setPass(1)
    setPlaying(false)
    setDirty(imported)
    navigate('playlistEditor')
    setError('')
    setNote(imported ? 'Imported copy · Save to keep it.' : '')
  }
  function edit(next: Partial<Draft>) {
    setDirty(true)
    setNote('')
    setError('')
    setList((old) => ({ ...old, ...next }))
  }
  function seek(t: number) {
    setPlaying(false)
    setTime(t)
    setPass(1)
  }
  function place(next: DraftCue[], i: number) {
    seek(total(next, Math.min(i, Math.max(0, next.length - 1))))
    edit({ cues: next })
  }
  function move(from: number, to: number) {
    place(reordered(cues, from, to), to)
  }
  const drag = useGroupDrag(cues, index, library || !editing, move, noPreview)
  function add(e: Entry) {
    if (full) return
    place(
      [...cues, { name: e.name, look: e.look, seconds: 10, fade: pixels(e.look) ? 0 : 1 }],
      cues.length,
    )
    setLibrary(false)
  }
  function timing(field: Field, text: string) {
    const value = parseTime(text, field)
    const updated = { ...cue, input: { ...cue.input, [field]: text } }
    if (value !== undefined) updated[field] = value
    place(
      cues.map((c, i) => (index === i ? updated : c)),
      index,
    )
  }
  function toggle() {
    if (!playing && time >= length) {
      setTime(0)
      setPass(1)
    }
    setPlaying(!playing)
  }
  useEffect(() => {
    if (!playing || !length) return
    const start = performance.now() - ((pass - 1) * length + time) * 1000
    const timer = window.setInterval(() => {
      const elapsed = (performance.now() - start) / 1000
      if (list.repeats && elapsed >= length * list.repeats) {
        setPlaying(false)
        setTime(length)
        return
      }
      setTime(elapsed % length)
      setPass(Math.floor(elapsed / length) + 1)
    }, 50)
    return () => clearInterval(timer)
  }, [playing, length, list.repeats])
  // A refresh is always read-only. Only a confirmed reload may replace the
  // draft, even if a previous refresh failed or the user has kept editing.
  async function refresh(reason: Refresh | 'reload') {
    setBusy(true)
    setPlaying(false)
    setError('')
    try {
      if (playbackConflict(reason)) {
        setRecovery({ reason, failed: !(await player.refreshStatus()) })
        return
      }
      const next = await api<Studio>('studio')
      save(next)
      const target = next.playlists?.find((s) => s.id === id)
      if (reason === 'reload' && target) {
        load(target)
        setNote('Latest playlist loaded')
        return
      }
      setRecovery({ reason: reason === 'reload' ? 'save' : reason })
    } catch {
      // Retrying a read never carries forward permission to discard edits.
      setRecovery({ reason: reason === 'reload' ? 'save' : reason, failed: true })
    } finally {
      setBusy(false)
    }
  }
  async function write(action: Mutation) {
    const remove = action === 'delete'
    const copy = action === 'copy'
    if ((!remove && invalid >= 0) || busy || retry || (!copy && conflict) || (remove && (!id || active)))
      return
    setBusy(true)
    setPlaying(false)
    setError('')
    setRecovery(undefined)
    try {
      const clean = { ...list, cues: cues.map(({ input, ...c }) => c) }
      const next = await api<Studio>('studio', {
        revision: studio.revision,
        ...(remove
          ? { action: 'deletePlaylist', id }
          : {
              action: 'savePlaylist',
              list: copy || !id ? clean : { ...clean, id },
              forRun: !copy && active ? player.status.runId : undefined,
            }),
      })
      save(next)
      if (remove) {
        setBaseline(undefined)
        browse('Playlist deleted')
      } else {
        load(next.playlists?.[0] ?? empty)
        setNote(active && !copy ? 'Saved for next play.' : 'Playlist saved')
      }
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined
      if (code === 'PLAYBACK_CHANGED' || code === 'PLAYLIST_ACTIVE') await refresh(code)
      else if (code === 'STALE_REVISION' || code === 'STUDIO_BUSY' || code === 'PLAYLIST_NOT_FOUND')
        await refresh(action)
      else setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function readImports() {
    navigate('playlistImport')
    setImports(undefined)
    setError('')
    setBusy(true)
    try {
      setImports(await api<Imported[]>('imports'))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const photo = { layout, count, reverse: controller?.reverse, paused: true }
  const missing =
    invalid >= 0
      ? 'Scene ' +
        (invalid + 1) +
        (issue(cues[invalid]) === 'seconds'
          ? ' · Use 1–3600 seconds or m:ss, with at most one decimal place.'
          : ' · Fade must be 0–' +
            Math.min(30, cues[invalid].seconds) +
            ' seconds, with at most one decimal place.')
      : !cue
        ? 'Add a scene to save this playlist.'
        : !list.name.trim()
          ? 'Name your playlist to save it.'
          : ''
  function warning() {
    if (error) return error
    if (retry)
      return playbackConflict(retry)
        ? 'Couldn’t check playback. Your draft is safe.'
        : 'Couldn’t refresh the studio. Your draft is safe.'
    if (recovery?.reason === 'copy') return 'The studio changed again. Review your draft and save again.'
    if (conflict || !recovery) return ''
    if (recovery.reason === 'PLAYLIST_ACTIVE' && active) return 'Stop this playlist before deleting it.'
    if (playbackConflict(recovery.reason))
      return 'Playback changed. Check the current playlist before trying again.'
    if (recovery.reason === 'delete')
      return 'Studio refreshed. Review the playlist and confirm deletion again.'
    return 'Studio refreshed. Review your draft and save again.'
  }
  const alert = warning()
  function help() {
    if (missing) return missing
    if (active) {
      if (!dirty) return 'No edits yet. You can save changes without stopping playback.'
      return 'Edits apply the next time you start this playlist. The current run stays the same.'
    }
    if (!controller) return 'Preview only · Connect WLED in Settings to play on lights.'
    if (dirty || !id) return 'Save the playlist before playing on lights.'
    if (player.stale) return 'Reconnecting to check playback…'
    if (suspended) return 'Resume the schedule above or play this saved version manually.'
    if (player.status.automated) return 'Switching overrides the schedule until its next event.'
    if (running) return 'Preview here or switch playlists without turning the lights off.'
    return 'Playback continues when you close the app.'
  }
  return (
    <Modal
      title={
        browsing ? 'Playlists' : editing ? (id ? 'Edit playlist' : 'New playlist') : 'Import from WLED'
      }
      kind={'shows' + (editing ? '' : ' collection') + (library ? ' adding' : '')}
      close={exit}
    >
      {prompt && (
        <div role="alertdialog" aria-label={promptMessage} className="show-confirm">
          <h3>{promptMessage}</h3>
          {prompt === 'delete' && dirty && <p>Unsaved changes will also be discarded.</p>}
          <div className="row">
            <button className="outline" autoFocus onClick={() => setPrompt(undefined)}>
              Cancel
            </button>
            <button
              className="danger"
              onClick={() => {
                setPrompt(undefined)
                if (prompt === 'delete') void write('delete')
                else if (prompt === 'reload') void refresh('reload')
                else if (prompt === 'browse') browse()
                else {
                  store()
                  close()
                }
              }}
            >
              {prompt === 'delete' ? 'Delete playlist' : 'Discard'}
            </button>
          </div>
        </div>
      )}
      <div inert={!!prompt} ref={editor}>
        {!browsing && (
          <div className="show-tools row">
            <button
              ref={navigation}
              className="all-playlists"
              disabled={busy}
              onClick={() => {
                setPlaying(false)
                confirmDiscard('browse')
              }}
            >
              <ArrowLeft />
              All playlists
            </button>
            {editing && id && (
              <button
                className="icon"
                aria-label="Delete playlist"
                title={deleteReason ?? 'Delete playlist'}
                aria-description={deleteReason}
                disabled={!!deleteReason || busy || conflict || !!retry}
                onClick={() => setPrompt('delete')}
              >
                <Trash2 />
              </button>
            )}
          </div>
        )}
        {(editing || player.failure || player.status.error || player.stale) && (
          <PlaybackBar player={player} />
        )}
        {browsing ? (
          <div className="show-picker">
            <div className="row show-create">
              <button className="primary" onClick={() => load(empty)}>
                <Plus /> New playlist
              </button>
              <button className="outline" disabled={!controller} onClick={readImports}>
                <Download /> Import from WLED
              </button>
            </div>
            {!controller && <p>Connect WLED in Settings to import playlists.</p>}
            {note && (
              <p className="show-feedback" role="status">
                {note}
              </p>
            )}
            <h3>
              Saved playlists <span>{saved.length}</span>
            </h3>
            {!saved.length && <p>Create a playlist or import one from WLED to get started.</p>}
            {saved.map((s, i) => {
              const current = s.id === player.status.id
              return (
                <button
                  key={s.id}
                  ref={s.id === id ? navigation : undefined}
                  className="saved-show"
                  aria-label={'Open playlist ' + s.name}
                  aria-describedby={'show-details-' + i}
                  aria-current={current ? 'true' : undefined}
                  onClick={() => load(s)}
                >
                  <Mini look={s.cues[0].look} />
                  <span className="saved-details">
                    <strong>{s.name}</strong>
                    <small id={'show-details-' + i}>
                      {current && <b>{player.status.paused ? 'Paused' : 'Playing'} · </b>}
                      {s.cues.length} {s.cues.length === 1 ? 'scene' : 'scenes'} · {duration(s.cues)} ·{' '}
                      {!s.repeats ? 'Loop' : s.repeats === 1 ? 'Once' : s.repeats + ' passes'}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              )
            })}
          </div>
        ) : !editing ? (
          <div className="show-picker">
            {error && <p role="alert">{error}</p>}
            {busy && <p role="status">Reading WLED playlists…</p>}
            {imports && (
              <>
                <h3>On WLED</h3>
                <p>Open a copy to edit in PixLlama. Your WLED presets stay unchanged.</p>
                {!imports.length && <p>No playlists found on WLED.</p>}
                {imports.map(({ source, list: copy, skipped, notes }) => (
                  <div key={source} className="import-entry">
                    <button
                      className="outline"
                      disabled={!copy.cues.length}
                      onClick={() => load(copy, true)}
                    >
                      <Download />
                      <span>{copy.name}</span>
                      <small>
                        {copy.cues.length} {copy.cues.length === 1 ? 'scene' : 'scenes'}
                      </small>
                    </button>
                    {!!skipped.length && <p>Unsupported scenes skipped · {skipped.join(', ')}</p>}
                    {!!notes.length && <p>{notes.join(' ')}</p>}
                  </div>
                ))}
              </>
            )}
          </div>
        ) : (
          <>
            <div className="show-grid" inert={busy}>
              <div className="show-editor">
                <div className="show-fields row">
                  <input
                    ref={title}
                    type="text"
                    placeholder="Playlist name"
                    aria-label="Playlist name"
                    maxLength={50}
                    value={list.name}
                    onChange={(e) => edit({ name: e.target.value })}
                  />
                  <select
                    aria-label="Repeat playlist"
                    value={list.repeats}
                    onChange={(e) => {
                      seek(time)
                      edit({ repeats: Number(e.target.value) })
                    }}
                  >
                    {Array.from(new Set([1, 2, 3, 5, 10, 0, list.repeats])).map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? 'Play once' : n === 0 ? 'Loop' : 'Play ' + n + '×'}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="show-screen">
                  {fading && <Photo {...photo} look={previous.look} at={previous.seconds + local} />}
                  <div className="show-layer" style={{ opacity: fading ? local / cue.fade : 1 }}>
                    <Photo {...photo} look={cue?.look ?? current.look} at={local} />
                  </div>
                  <div className="show-label">
                    <span>
                      {plan(cue?.look ?? current.look, previewSettings).kind === 'live'
                        ? 'Live only'
                        : 'Preview'}
                    </span>
                    {cue && <strong>{cue.name}</strong>}
                  </div>
                </div>
                <div className="row show-transport">
                  <button
                    className="icon"
                    aria-label={playing ? 'Pause playlist preview' : 'Play playlist preview'}
                    disabled={!cue || invalid >= 0}
                    onClick={toggle}
                  >
                    {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
                  </button>
                  <div className="show-scrubber">
                    <div className="show-breaks" aria-hidden="true">
                      {cues.map((c, i) => (
                        <span key={i} style={{ flex: c.seconds }} />
                      ))}
                    </div>
                    <input
                      type="range"
                      aria-label="Playlist position"
                      value={time}
                      disabled={!cue}
                      max={length || 1}
                      min={0}
                      step={0.1}
                      style={{ '--filled': (length ? (100 * time) / length : 0) + '%' } as CSSProperties}
                      onChange={(e) => seek(Number(e.target.value))}
                    />
                  </div>
                  <small>
                    {fmt(playing ? Math.floor(time) : time)} / {fmt(length)}
                  </small>
                </div>
                <div className="row between show-heading">
                  <h3>
                    Timeline <small>{full ? '32 of 32' : cues.length || ''}</small>
                  </h3>
                  <button
                    className="outline compact-add"
                    disabled={full}
                    onClick={() => {
                      setPlaying(false)
                      setLibrary(true)
                    }}
                  >
                    <Plus />
                    Add scene
                  </button>
                  <small className="drag-hint">{cues.length > 1 ? 'Drag scenes to reorder' : ''}</small>
                </div>
                {!cue && (
                  <div className="empty-timeline">
                    <ListMusic />
                    <p>Start with a scene, effect or pattern.</p>
                  </div>
                )}
                <div ref={drag.rail} className={'cue-rail' + (drag.drag ? ' sorting' : '')}>
                  {cues.map((c, i) => (
                    <button
                      key={i}
                      onKeyDown={(e) => {
                        if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                          e.preventDefault()
                          const to = i + (e.key === 'ArrowLeft' ? -1 : 1)
                          if (to >= 0 && to < cues.length) {
                            move(i, to)
                            ;(drag.rail.current?.children[to] as HTMLButtonElement)?.focus()
                          }
                        }
                      }}
                      aria-pressed={index === i}
                      aria-label={'Scene ' + (i + 1) + ', ' + c.name}
                      className={drag.drag?.from === i ? 'dragging' : ''}
                      onPointerDown={(e) => {
                        setPlaying(false)
                        drag.start(e, i)
                      }}
                      onPointerMove={(e) => drag.update(e, false)}
                      onPointerUp={(e) => drag.update(e, true)}
                      onPointerCancel={drag.cancel}
                      onLostPointerCapture={drag.cancel}
                      style={{ transform: drag.transform(i) }}
                      onClick={(e) => {
                        if (e.detail && drag.ignoreClick.current) return
                        seek(total(cues, i))
                      }}
                    >
                      <span className="group-grip">
                        <GripVertical />
                      </span>
                      <span>
                        <Mini look={c.look} />
                        <b>{c.name}</b>
                        <small>
                          {issue(c) ? (
                            'Check timing'
                          ) : (
                            <>
                              {c.seconds}s{c.fade && !pixels(c.look) ? ' · ' + c.fade + 's fade' : ''}
                            </>
                          )}
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
                {cue && (
                  <>
                    <div className="cue-edit row" onFocus={() => setPlaying(false)}>
                      <div className="row cue-fields" key={index}>
                        <Timing field="seconds" cue={cue} onChange={timing} />
                        {!pixels(cue.look) && <Timing field="fade" cue={cue} onChange={timing} />}
                      </div>
                      <div className="row cue-actions">
                        <button
                          className="icon"
                          aria-label="Move scene earlier"
                          disabled={!index}
                          onClick={() => move(index, index - 1)}
                        >
                          <ArrowLeft />
                        </button>
                        <button
                          className="icon"
                          aria-label="Move scene later"
                          disabled={index === cues.length - 1}
                          onClick={() => move(index, index + 1)}
                        >
                          <ArrowRight />
                        </button>
                        <button
                          className="icon"
                          aria-label="Duplicate scene"
                          disabled={full}
                          onClick={() => {
                            const next = [...cues]
                            next.splice(index, 0, cue)
                            place(next, index + 1)
                          }}
                        >
                          <Copy />
                        </button>
                        <button
                          className="icon"
                          aria-label="Remove scene"
                          onClick={() =>
                            place(
                              cues.filter((_, i) => i !== index),
                              index,
                            )
                          }
                        >
                          <Trash2 />
                        </button>
                      </div>
                    </div>
                    <small id="timing-help">
                      {issue(cue)
                        ? 'Check timing before saving.'
                        : 'Duration · ' + cue.seconds + ' s · Enter seconds or m:ss'}
                    </small>
                    {pixels(cue.look) && (
                      <small>Per-LED patterns switch instantly without fading.</small>
                    )}
                  </>
                )}
              </div>
              <Library
                allEffects={allEffects}
                scenes={studio.scenes}
                current={current}
                full={full}
                add={add}
                back={() => setLibrary(false)}
              />
            </div>
            <div ref={footer} className={'show-footer' + (active ? ' active-list' : '')}>
              <div id="playlist-save-info">
                {failed && <p role="alert">{storageWarning}</p>}
                {invalid >= 0 && invalid !== index && (
                  <button className="fix-timing" onClick={() => seek(total(cues, invalid))}>
                    Go to scene {invalid + 1}
                  </button>
                )}
                {conflict && (
                  <p role="alert">
                    {latest
                      ? 'This playlist changed on another device. Save a copy to keep both versions.'
                      : 'This playlist was deleted on another device. Save your draft as a new playlist.'}
                  </p>
                )}
                {alert && <p role="alert">{alert}</p>}
                {!retry && (alert || conflict) && missing && <small>{missing}</small>}
                {!alert && !conflict && (
                  <small role="status">
                    {note && invalid < 0 ? (
                      <span>
                        <Check />
                        {note}
                      </span>
                    ) : (
                      help()
                    )}
                  </small>
                )}
              </div>
              {retry ? (
                <button className="outline" disabled={busy} onClick={() => refresh(retry)}>
                  Retry refresh
                </button>
              ) : conflict ? (
                <div className="show-resolution row">
                  <button
                    className="primary"
                    aria-describedby="playlist-save-info"
                    disabled={busy || !!missing}
                    onClick={() => write('copy')}
                  >
                    {latest ? 'Save as copy' : 'Save as new'}
                  </button>
                  {latest && (
                    <button className="outline" disabled={busy} onClick={() => setPrompt('reload')}>
                      Reload latest
                    </button>
                  )}
                  <button disabled={busy} onClick={() => title.current?.focus()}>
                    Keep editing
                  </button>
                </div>
              ) : (
                <>
                  <button
                    className={active ? 'primary' : 'outline'}
                    aria-describedby="playlist-save-info"
                    disabled={!dirty || busy || !!missing}
                    onClick={() => write('save')}
                  >
                    <Save />
                    {active ? 'Save for next play' : 'Save playlist'}
                  </button>
                  {!active && (
                    <button
                      className={running ? 'primary switch-show' : 'primary'}
                      aria-describedby="playlist-save-info"
                      disabled={!id || dirty || !player.canPlay || busy}
                      onClick={() => {
                        setPlaying(false)
                        player.command(id)
                      }}
                    >
                      <Radio />
                      {running ? 'Switch to ' + list.name : 'Play on lights'}
                    </button>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
