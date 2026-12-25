import { useTabDraft, storageWarning, useProjectEditor, type ProjectEditor } from './drafts'
import { memo, useState, useRef, useEffect } from 'react'
import {
  AudioLines,
  Check,
  Grid3X3,
  Palette as PaletteIcon,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import { Modal, Swatch } from './components'
import { Lights } from './Lights'
import { type Visibility, type Effect, type Palette } from './model'
import { available, keyOf, makeLook, recommended, shown, type Library, type Kind } from './library'
import { needsPalette, plan, usePreviews } from './preview'
import './library.css'

type Item = Effect | Palette
const label = (item: Item) => ('label' in item ? item.label : item.name)
function describe(item: Item, settings: ReturnType<typeof usePreviews>) {
  if (item.unavailable) return 'Unavailable on this controller'
  if ('pal' in item) {
    const meta = item.meta
    if (meta?.incompatible) return 'Matrix only · Requires a 2D layout'
    const kind = plan(makeLook(item, settings.allPalettes), settings).kind
    const features = [
      kind === 'live' ? 'Live only' : kind === 'wled' ? 'WLED preview' : 'Basic preview',
      meta?.audio && (kind === 'wled' ? 'Simulated audio' : 'Audio'),
      (meta?.matrix || item.matrix) && 'Strip + 2D',
    ]
    return features.filter(Boolean).join(' · ')
  }
  if (item.id >= 128) return 'Custom palette'
  if (item.id <= 1) return settings.enabled && !settings.failed ? 'WLED preview' : 'Live only'
  if (needsPalette(item.id) && settings.paletteStops?.[item.id]) return 'Colors from WLED'
  return item.name !== item.label ? item.name.replace(/^\* /, '') : 'WLED palette'
}
const Art = memo(function Art({ item }: { item: Item }) {
  const settings = usePreviews()
  if ('label' in item)
    return (
      <Swatch
        colors={
          item.colors.length
            ? item.colors
            : item.id === 3
              ? ['#ff1427', '#fff3d8']
              : item.id === 4
                ? ['#0cc35b', '#fff3d8', '#ff1427']
                : []
        }
      />
    )
  const meta = item.meta
  const look = makeLook(item, settings.allPalettes, 100)
  return (
    <span className="library-art" aria-hidden>
      {meta?.incompatible ? (
        <Grid3X3 />
      ) : plan(look, settings).kind !== 'live' ? (
        <Lights look={look} paused />
      ) : meta?.audio ? (
        <AudioLines />
      ) : (
        <Radio />
      )}
    </span>
  )
})
type Backup = { revision: number; draft: Visibility; kind: Kind }
export function EffectLibrary(
  props: ProjectEditor & {
    initial: Kind
    library: Library
    targetId?: string
  },
) {
  const { library, targetId } = props
  const { initial, store, failed } = useTabDraft<Backup>('library')
  const project = useProjectEditor(props, 'library', initial?.revision, () => store())
  const { busy } = project
  const settings = project.base.library
  const [kind, setKind] = useState(initial?.kind ?? props.initial)
  const previews = usePreviews()
  const detail = (item: Item) => describe(item, previews)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const [draft, setDraft] = useState<Visibility>(
    initial?.draft ?? settings ?? { effects: {}, palettes: {} },
  )
  const list = useRef<HTMLDivElement>(null)
  const isEffects = kind === 'effects'
  const items: Item[] = isEffects ? library.allEffects : library.allPalettes
  const values = draft[kind]
  const visible = (item: Item) => shown(item, values)
  const enabled = items.filter(available)
  const count = enabled.filter(visible).length
  const filters = [
    'All',
    'Recommended',
    'Shown',
    'Hidden',
    ...(isEffects ? ['2D', 'Audio'] : ['Custom']),
  ]
  const matches = items.filter((item) => {
    const term = query.trim().toLowerCase()
    if (
      term &&
      !(label(item) + ' ' + item.name + ' ' + detail(item) + ' ' + item.id).toLowerCase().includes(term)
    )
      return false
    switch (filter) {
      case 'Recommended':
        return recommended(item)
      case 'Shown':
        return visible(item)
      case 'Hidden':
        return available(item) && !visible(item)
      case 'Audio':
        return 'pal' in item && item.meta?.audio
      case '2D':
        return 'pal' in item && (item.matrix || item.meta?.matrix)
      case 'Custom':
        return item.id >= 128
      default:
        return true
    }
  })
  const filtered = !!query.trim() || filter !== 'All'
  const compatible = matches.filter(available)
  const hidden = compatible.filter((item) => !visible(item))
  const modified = compatible.filter((item) => keyOf(item) in values)
  function change(next: Record<string, boolean>) {
    setDraft({ ...draft, [kind]: next })
  }
  function setItem(next: Record<string, boolean>, item: Item, on: boolean) {
    if (on === recommended(item)) delete next[keyOf(item)]
    else next[keyOf(item)] = on
  }
  function resetView() {
    setQuery('')
    setFilter('All')
    list.current?.scrollTo(0, 0)
  }
  const dirty = (['effects', 'palettes'] as const).some((group) => {
    const before = settings?.[group] ?? {}
    const after = draft[group]
    return (
      Object.keys(after).length !== Object.keys(before).length ||
      Object.keys(before).some((k) => before[k] !== after[k])
    )
  })
  const close = () => project.exit(dirty)
  const data = { library: draft, targetId }
  useEffect(() => {
    store(dirty ? { revision: project.revision, draft, kind } : undefined)
  }, [dirty, draft, kind, project.revision, store])
  return (
    <Modal kind="effect-library" title="Effect Library" close={close}>
      {project.confirmation(data)}
      <div className="library-tools">
        <div className="library-tabs row">
          {(['effects', 'palettes'] as const).map((k) => (
            <button
              key={k}
              aria-pressed={kind === k}
              onClick={() => {
                setKind(k)
                resetView()
              }}
            >
              {k === 'effects' ? (
                <>
                  <Sparkles />
                  Effects
                </>
              ) : (
                <>
                  <PaletteIcon />
                  Palettes
                </>
              )}
            </button>
          ))}
        </div>
        <div className="row">
          <div className="search">
            <Search />
            <input
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
              type="search"
              placeholder={'Search ' + kind}
              aria-label={'Search library ' + kind}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                list.current?.scrollTo(0, 0)
              }}
            />
            {query && (
              <button
                className="icon"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('')
                  list.current?.scrollTo(0, 0)
                }}
              >
                <X />
              </button>
            )}
          </div>
          <button
            className="outline"
            aria-label="Refresh from WLED"
            title="Refresh from WLED"
            disabled={library.busy || !library.refresh}
            onClick={library.refresh}
          >
            <RefreshCw className={library.busy ? 'spin' : ''} />
          </button>
        </div>
        <div className="library-filters row" role="group" aria-label="Filter library">
          {filters.map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              onClick={() => {
                setFilter(f)
                list.current?.scrollTo(0, 0)
              }}
            >
              {f}
            </button>
          ))}
        </div>
        <div className="library-bulk row">
          <span role="status">
            {library.busy ? 'Reading WLED…' : count + ' of ' + enabled.length + ' shown'}
          </span>
          <button
            disabled={busy || library.busy || !hidden.length}
            title={(filtered ? 'Show matching ' : 'Show all compatible ') + kind}
            onClick={() => {
              const next = { ...values }
              for (const item of hidden) setItem(next, item, true)
              change(next)
            }}
          >
            {filtered ? 'Show matching (' + hidden.length + ')' : 'Show all'}
          </button>
          <button
            disabled={
              busy || library.busy || (filtered ? !modified.length : !Object.keys(values).length)
            }
            onClick={() => {
              if (!filtered) return change({})
              const next = { ...values }
              for (const item of modified) delete next[keyOf(item)]
              change(next)
            }}
            title={'Restore recommended visibility for ' + (filtered ? 'matching ' : '') + kind}
          >
            {!filtered && <RotateCcw />}
            {filtered ? 'Reset matching' : 'Reset'}
          </button>
        </div>
        {library.warning && <p className="library-warning">{library.warning}</p>}
      </div>
      <div
        className="library-list"
        ref={list}
        aria-label={isEffects ? 'Effect visibility' : 'Palette visibility'}
      >
        {matches.map((item) => (
          <button
            key={kind + keyOf(item)}
            role="switch"
            aria-label={'Show ' + label(item)}
            aria-description={detail(item)}
            aria-checked={visible(item)}
            disabled={busy || !available(item)}
            onClick={() => {
              const next = { ...values }
              setItem(next, item, !visible(item))
              change(next)
            }}
          >
            <Art item={item} />
            <span className="library-name">
              <strong>{label(item)}</strong>
              <small>{detail(item)}</small>
            </span>
            <span className="library-toggle" aria-hidden>
              <span>{visible(item) && <Check />}</span>
            </span>
          </button>
        ))}
        {!matches.length && (
          <div className="library-empty">
            <p>{library.busy ? 'Reading WLED…' : 'No matching ' + kind + '.'}</p>
            <button className="outline" onClick={resetView}>
              Clear filters
            </button>
          </div>
        )}
      </div>
      <div className="library-footer">
        {failed && <p role="alert">{storageWarning}</p>}
        {project.message ? (
          <p role="alert">{project.message}</p>
        ) : (
          <p>Shared across devices. Saved scenes and playlists stay intact.</p>
        )}
        <div className="row">
          <button className="outline" disabled={busy} onClick={close}>
            Cancel
          </button>
          {project.retry ? (
            <button className="outline" disabled={busy} onClick={project.refresh}>
              Retry refresh
            </button>
          ) : (
            <button className="primary" disabled={!dirty || busy} onClick={() => project.submit(data)}>
              <Check />
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
