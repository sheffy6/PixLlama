import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  AudioLines,
  ArrowLeft,
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Ellipsis,
  Settings as SettingsIcon,
  Heart,
  House,
  ImagePlus,
  LayoutGrid,
  LibraryBig,
  ListMusic,
  PanelsLeftRight,
  Maximize,
  Minimize,
  Pause,
  Play,
  Power,
  Radio,
  Square,
  CircleAlert,
  Search,
  Send,
  SlidersHorizontal,
  Smartphone,
  Spline,
  Trash2,
  X,
  LoaderCircle,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import './style.css'
import {
  api,
  defaults,
  effectOf,
  sample,
  type Block,
  type Look,
  type Pattern,
  type Design,
  type Studio,
} from './model'
import { EffectLibrary } from './EffectLibrary'
import { useLibrary, resolveEffect, makeLook, type Kind } from './library'
import { plan, PreviewContext, usePreviewSettings, previewDescription, flashes } from './preview'
import { Brand, Modal, Palettes, Settings } from './components'
import { Access, TrustedDevices, type Session } from './Devices'
import { Setup, useFirstRun } from './Setup'
import { DraftSession, useInterruptedEditor, useTabDraft, storageWarning } from './drafts'
import { Editor } from './Editor'
import { Lights, Photo } from './Lights'
import { useController } from './useController'
import { PatternBuilder, starters } from './PatternBuilder'
import { useNowPlaying } from './useNowPlaying'
import { NowPlayingPanel, PlaylistBar } from './NowPlayingPanel'
import { PlaylistBuilder, type PlaylistView } from './PlaylistBuilder'
import { useShowPlayer, PlaybackBar } from './useShowPlayer'
import { QuickPicks } from './QuickPicks'
import './dashboard.css'

type Tab = 'Effects' | 'Controls' | 'Patterns' | 'My scenes'
type Dialog =
  | 'houseTools'
  | 'photo'
  | 'editor'
  | 'palette'
  | 'library'
  | 'controller'
  | 'phone'
  | 'save'
  | 'updateScene'
  | 'delete'
  | 'discardDesign'
  | 'expand'
  | PlaylistView
  | 'favorites'
  | null
const categories = ['All', 'Twinkle', 'Motion', 'Ambient', 'Favorites']
type Scene = Studio['scenes'][number]
type PreviewDraft = {
  look: Look
  pattern?: Pattern
  patternActive: boolean
  tab: Tab
  sources: { effect?: Scene; pattern?: Scene }
  names: Record<string, string>
}
// Carry favorites and the selected run forward on the same browser origin.
function preference(key: string) {
  const current = 'pixllama-' + key
  const legacy = 'luma-' + key
  const value = localStorage.getItem(current) ?? localStorage.getItem(legacy)
  if (value !== null && localStorage.getItem(legacy) !== null) {
    localStorage.setItem(current, value)
    localStorage.removeItem(legacy)
  }
  return value
}

function App({ session }: { session: Session }) {
  const canManage = session.role === 'owner' || session.role === 'admin'
  const onboarding = useFirstRun(canManage)
  const { initial, store, failed } = useTabDraft<PreviewDraft>('preview')
  const interrupted = useInterruptedEditor()
  const restored = useRef(false)
  const [look, setPreview] = useState<Look>(() => initial?.look ?? defaults(80))
  const [patternDraft, setPatternDraft] = useState(initial?.pattern)
  const [dragPreview, setDragPreview] = useState<Block[] | null>(null)
  const [patternScene, setPatternScene] = useState(0)
  const [patternActive, setPatternActive] = useState(initial?.patternActive ?? false)
  const pattern: Pattern = patternDraft ?? { blocks: starters[0].blocks, bri: look.bri }
  const design: Design = patternActive ? pattern : look
  const [studio, setStudio] = useState<Studio>({ layout: null, scenes: [], revision: 0 })
  const [access, setAccess] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [tab, setTab] = useState<Tab>(initial?.tab ?? 'Effects')
  const [watching, setWatching] = useState(true)
  const [compact, setCompact] = useState(() => matchMedia('(max-width: 840px)').matches)
  const [folded, setFolded] = useState(false)
  const collapsed = !watching && compact && folded
  useEffect(() => {
    const screen = matchMedia('(max-width: 840px)')
    const update = () => setCompact(screen.matches)
    screen.addEventListener('change', update)
    return () => screen.removeEventListener('change', update)
  }, [])
  const [hasPreview, setHasPreview] = useState(!!initial)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [category, setCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [favorite, setFavorite] = useState<number[]>(() => JSON.parse(preference('hearts') || '[]'))
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [playFlashes, setPlayFlashes] = useState(false)
  const gated = !patternActive && flashes(look.fx)
  const previewPaused = paused || (gated && !playFlashes)
  const [names, setNames] = useState<PreviewDraft['names']>(initial?.names ?? {})
  const [sources, setSources] = useState<PreviewDraft['sources']>(initial?.sources ?? {})
  const kind = patternActive ? 'pattern' : 'effect'
  const source = sources[kind]
  const nameKey = kind + (dialog === 'updateScene' ? '-update' : '-new')
  const name = names[nameKey] ?? (dialog === 'updateScene' ? (source?.name ?? '') : '')
  function setName(value: string) {
    setNames((previous) => ({ ...previous, [nameKey]: value }))
  }
  function setSource(scene?: Scene, key = kind) {
    setSources((previous) => ({ ...previous, [key]: scene }))
    setNames((previous) =>
      Object.fromEntries(Object.entries(previous).filter(([id]) => !id.startsWith(key + '-'))),
    )
  }
  useEffect(() => {
    if (hasPreview) store({ look, pattern: patternDraft, patternActive, tab, sources, names })
  }, [hasPreview, look, patternDraft, patternActive, tab, sources, names, store])
  useEffect(() => {
    if (!loaded || restored.current) return
    restored.current = true
    if (interrupted) setDialog(interrupted)
  }, [loaded, interrupted])
  const [replacement, setReplacement] = useState<{ next: Design; scene?: Scene }>()
  const [deleting, setDeleting] = useState('')
  const [notice, setNotice] = useState<{ text: string; failed: boolean }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const timer = useRef(0)
  const {
    controller,
    checking,
    offline,
    sending,
    live,
    refresh,
    observe,
    stopLive,
    startLive,
    edit,
    power,
    togglePlaylist,
    apply,
    quick,
    dim,
  } = useController(toast)
  const showPlayer = useShowPlayer(controller, studio.revision, refresh, !!sending)
  useEffect(() => {
    if (showPlayer.status.runId) stopLive()
  }, [showPlayer.status.runId, stopLive])
  const openPlaylists = (
    <button
      disabled={!loaded}
      onClick={() => {
        previewOnly()
        show('playlists')
      }}
    >
      <ListMusic />
      Playlists
    </button>
  )
  const player = useNowPlaying(watching ? controller?.targetId : undefined, observe)
  const playlist = !showPlayer.status.id && !showPlayer.status.override && controller?.playlist && (
    <PlaylistBar
      device={controller}
      playlist={controller.playlist}
      busy={!!sending}
      pending={sending === 'pause' || sending === 'resume'}
      toggle={togglePlaylist}
      watching={watching}
    />
  )
  function watch() {
    previewOnly()
    setWatching(true)
    window.scrollTo({ top: 0 })
  }
  function backToPreview() {
    setWatching(false)
    setHasPreview(true)
    refresh()
    window.scrollTo({ top: 0 })
  }
  const powerOff = controller?.on || sending === 'live'
  function previewOnly() {
    if (!live) return
    stopLive()
    setNotice(undefined)
  }
  function setLook(next: Design) {
    const patterned = 'blocks' in next
    setPatternActive(patterned)
    if (patterned) setPatternDraft(next)
    else setPreview(next)
    edit(next)
  }
  function saveScene(replace: boolean) {
    show(replace ? 'updateScene' : 'save')
  }
  // Keep the version the user opened. A background sync can advance the
  // project revision while the editor still contains an older draft.
  const saved = source && studio.scenes.find((s) => s.id === source.id)
  const changedElsewhere = !!source && JSON.stringify(saved) !== JSON.stringify(source)
  const replacing = dialog === 'updateScene'
  const sceneActions = source ? (
    <div className="scene-actions">
      <p>
        Editing <strong>{source.name}</strong>
      </p>
      {changedElsewhere ? (
        <p role="status">This scene changed or was removed. Save a copy or reopen it in My scenes.</p>
      ) : (
        <button className="primary" onClick={() => saveScene(true)}>
          <Bookmark /> Update scene
        </button>
      )}
      <button className="outline" onClick={() => saveScene(false)}>
        Save as new
      </button>
    </div>
  ) : (
    <button className="outline save" onClick={() => saveScene(false)}>
      <Bookmark /> Save scene
    </button>
  )
  const projectVersion = useRef(-1)
  const playlistsOpen =
    dialog === 'playlists' || dialog === 'playlistEditor' || dialog === 'playlistImport'
  const [libraryTab, setLibraryTab] = useState<Kind>('effects')
  const library = useLibrary(
    controller,
    studio.library,
    dialog === 'library' || playlistsOpen || !watching,
    !!look.native,
  )
  const selectedEffect = resolveEffect(look, library.allEffects)
  const { visibleEffects, previews } = library
  const count = controller?.count || 300
  const previewsConfig = usePreviewSettings(count, library)
  const effect = {
    ...selectedEffect,
    description: previewDescription(look, selectedEffect.description, previewsConfig),
  }
  const needsLive = plan(design, previewsConfig).kind === 'live'
  function manage(kind: Kind) {
    previewOnly()
    setLibraryTab(kind)
    show('library')
  }
  const manageEffects = (
    <button className="outline manage-effects" disabled={!loaded} onClick={() => manage('effects')}>
      <LibraryBig />
      Manage effects
    </button>
  )
  useEffect(() => {
    if (!hasPreview && library.entries.length && !visibleEffects.some((e) => e.id === look.fx))
      setPreview(library.entries[0].look)
  }, [hasPreview, library.entries, visibleEffects, look.fx])
  const designName = patternActive ? 'Pattern' : effect.name
  const layout = studio.layout || sample
  // A photo can include planned runs. Match a selected run by its points
  // so a new or reordered layout never maps output to an unrelated path.
  const [selectedRun, setSelectedRun] = useState(() => preference('playing-run'))
  const run = useMemo(
    () => (selectedRun ? layout.paths.findIndex((path) => JSON.stringify(path) === selectedRun) : -1),
    [layout, selectedRun],
  )
  const outputLayout = useMemo(
    () => (run < 0 ? layout : { ...layout, paths: [layout.paths[run]] }),
    [layout, run],
  )
  function mapOutput(index: number) {
    const path = index < 0 ? null : JSON.stringify(layout.paths[index])
    if (path) localStorage.setItem('pixllama-playing-run', path)
    else localStorage.removeItem('pixllama-playing-run')
    setSelectedRun(path)
  }
  const scenes = tab === 'My scenes'
  useEffect(() => {
    if (studio.revision > 0) projectVersion.current = studio.revision
  }, [studio])
  const filtered = visibleEffects.filter(
    (e) =>
      (category === 'All' ||
        category === e.category ||
        (category === 'Favorites' && favorite.includes(e.id))) &&
      (e.name + ' ' + e.description + ' ' + e.category)
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
  )
  function show(next: Dialog) {
    setError('')
    setDialog(next)
  }
  function close() {
    if (!busy) show(null)
  }
  function toast(text: string, failed = false) {
    clearTimeout(timer.current)
    setNotice({ text, failed })
    timer.current = window.setTimeout(() => setNotice(undefined), failed ? 6500 : 3000)
  }
  useEffect(() => {
    // Browse the latest saved playlists, but never sync over an editor's draft.
    if (dialog && dialog !== 'playlists') return
    let cancelled = false
    let syncing = false
    async function sync() {
      if (document.hidden || syncing) return
      syncing = true
      try {
        if (projectVersion.current !== -1) {
          const { revision } = await api<{ revision: number }>('revision')
          if (cancelled) return
          setAccess('')
          if (revision === projectVersion.current) return
        }
        const value = await api<Studio>('studio')
        if (cancelled) return
        projectVersion.current = value.revision
        setStudio(value)
        setLoaded(true)
        setAccess('')
      } catch (e) {
        if (!cancelled) setAccess((e as Error).message)
      } finally {
        syncing = false
      }
    }
    function load() {
      if (document.hidden) return
      sync()
    }
    load()
    document.addEventListener('visibilitychange', load)
    const syncId = setInterval(sync, 8000)
    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', load)
      clearInterval(syncId)
    }
  }, [dialog])
  async function update(params: object) {
    const next = await api<Studio>('studio', { ...params, revision: studio.revision })
    setStudio(next)
    show(null)
    return next
  }
  async function saveDesign() {
    if (replacing && (!source || changedElsewhere)) return
    try {
      const next = await update({
        ...(replacing ? { action: 'updateScene', id: source?.id } : { action: 'save' }),
        name,
        look: design,
      })
      setSource(replacing ? next.scenes.find((s) => s.id === source?.id) : next.scenes[0])
      toast(replacing ? 'Scene updated' : 'Saved to My scenes')
    } catch (e) {
      if ((e as { status?: number }).status !== 409) throw e
      // Sync is suspended inside a modal. Refresh the saved version while
      // keeping the user's draft intact and never retry a write automatically.
      const latest = await api<Studio>('studio')
      setStudio(latest)
      throw new Error('Another device saved changes. Review your edits before saving again.')
    }
  }
  async function submit(fn: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function choose(next: Design, scene?: Scene, confirmed = false) {
    const key = 'blocks' in next ? 'pattern' : 'effect'
    const original = sources[key]
    const previous = key === 'pattern' ? pattern : look
    const changed = original && JSON.stringify(original.look) !== JSON.stringify(previous)
    const rename = names[key + '-update']
    // A named design or an edited saved scene deserves a discard decision.
    // Ordinary browsing and switching between the two editors stay one tap.
    if (
      !confirmed &&
      (changed || names[key + '-new']?.trim() || (rename !== undefined && rename !== original?.name))
    ) {
      setReplacement({ next, scene })
      show('discardDesign')
      return
    }
    setSource(scene, key)
    setPlayFlashes(false)
    setLook(next)
    if (scenes) {
      if ('blocks' in next) setPatternScene((n) => n + 1)
      setTab('blocks' in next ? 'Patterns' : 'Controls')
    }
    if (!collapsed && window.scrollY > 90)
      window.scrollTo({
        top: 0,
        behavior: matchMedia('(prefers-reduced-motion: reduce), (pointer: coarse)').matches
          ? 'instant'
          : 'smooth',
      })
  }
  function switchTab(next: Tab) {
    if (watching) backToPreview()
    // Browsing only changes the preview. Live output is driven by explicit
    // design choices and adjustments through setLook, never by navigation.
    if (next !== 'My scenes') setPatternActive(next === 'Patterns')
    setTab(next)
    window.scrollTo({ top: 0 })
  }
  function heart(id: number) {
    const next = favorite.includes(id) ? favorite.filter((i) => i !== id) : [...favorite, id]
    localStorage.setItem('pixllama-hearts', JSON.stringify(next))
    setFavorite(next)
  }
  const pause = !watching && !patternActive && !needsLive && (
    <button
      className="glass icon"
      aria-label={previewPaused ? 'Play preview' : 'Pause preview'}
      title={previewPaused ? 'Play preview' : 'Pause preview'}
      onClick={() => {
        if (gated) setPlayFlashes(previewPaused)
        setPaused(!previewPaused)
      }}
    >
      {previewPaused ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
    </button>
  )
  const watchButton = (
    <button
      className={compact ? 'glass icon watch-choice' : 'glass watch-choice'}
      aria-label="Now playing"
      onClick={watch}
      title="Watch live LED output from WLED"
    >
      <AudioLines />
      {!compact && 'Now playing'}
    </button>
  )
  const photo = watching ? (
    <Photo
      key="output"
      layout={outputLayout}
      feed={player.feed}
      count={player.status.device?.count ?? count}
    />
  ) : (
    <Photo
      layout={layout}
      paused={previewPaused}
      look={patternActive && dragPreview ? { ...pattern, blocks: dragPreview } : design}
      count={count}
      reverse={controller?.reverse}
    />
  )
  const phoneButton = canManage && (
    <button
      className="icon phone"
      title="Trusted devices"
      aria-label="Trusted devices"
      onClick={() => show('phone')}
    >
      <Smartphone />
    </button>
  )
  const powerLabel = !controller
    ? 'Connect WLED to control power'
    : powerOff
      ? 'Turn lights off'
      : 'Turn lights on'
  const powerButton = (
    <button
      className="outline power"
      disabled={!controller || (!!sending && sending !== 'live')}
      title={powerLabel}
      aria-label={powerLabel}
      aria-busy={sending === 'power'}
      onClick={power}
    >
      {sending === 'power' ? <LoaderCircle className="spin" /> : <Power />}
      <span>{!controller ? 'Power' : powerOff ? 'Turn off' : 'Turn on'}</span>
    </button>
  )
  const navigation = (
    <>
      <button
        className={watching ? 'active' : ''}
        aria-current={watching ? 'page' : undefined}
        onClick={watch}
      >
        <House />
        Home
      </button>
      {(['Effects', 'Patterns', 'My scenes'] as const).map((t) => {
        const active = !watching && (tab === t || (t === 'Effects' && tab === 'Controls'))
        return (
          <button
            key={t}
            className={active ? 'active' : ''}
            aria-current={active ? 'page' : undefined}
            onClick={() => switchTab(t)}
          >
            {t === 'Effects' ? <LayoutGrid /> : t === 'Patterns' ? <PanelsLeftRight /> : <Bookmark />}
            {t}
          </button>
        )
      })}
      {openPlaylists}
    </>
  )
  const failure = error && <p role="alert">{error}</p>
  return (
    <PreviewContext.Provider value={previewsConfig}>
      <header>
        <div className="shell row">
          <button className="brand-home" aria-label="PixLlama home" onClick={watch}>
            <Brand />
          </button>
          <nav className="row desktop" aria-label="Main">
            {navigation}
          </nav>
          <div className="spacer" />
          {phoneButton}
          <button
            className="device"
            aria-label="Settings"
            title="Settings and controller status"
            onClick={() => {
              previewOnly()
              show('controller')
              refresh()
            }}
          >
            <i className={'status ' + (controller ? 'online' : offline || access ? 'offline' : '')} />
            <span className="device-name">
              {controller ? 'WLED' : offline || access ? 'Offline' : 'Connecting'}
            </span>
            <span className="led-count">{controller ? '·  ' + count + ' LEDs' : ''}</span>
            <SettingsIcon />
          </button>
          {hasPreview && (
            <div className="row light-actions">
              {!watching && !showPlayer.status.id && powerButton}
              {watching ? (
                <button
                  className="primary apply exit-player"
                  onClick={backToPreview}
                  aria-label="Back to preview"
                >
                  <ArrowLeft /> <span>Back to preview</span>
                  <span>Preview</span>
                </button>
              ) : live ? (
                <button className="apply stop-live" onClick={previewOnly}>
                  <Square fill="currentColor" />
                  Stop live
                </button>
              ) : (
                <button
                  className="primary apply"
                  disabled={!!sending}
                  aria-busy={sending === 'apply'}
                  onClick={() => {
                    if (controller) apply(design)
                    else {
                      show('controller')
                      refresh()
                    }
                  }}
                >
                  {sending === 'apply' ? <LoaderCircle className="spin" /> : <Send />}
                  {sending === 'apply' ? 'Applying…' : 'Apply to lights'}
                </button>
              )}
            </div>
          )}
        </div>
      </header>
      {!watching && (
        <div className="shell">
          <PlaybackBar player={showPlayer} />
        </div>
      )}
      {!watching && playlist && <div className="shell playlist-wrap">{playlist}</div>}
      <main
        className={
          'shell ' +
          (watching
            ? 'watching'
            : tab === 'Controls'
              ? 'adjusting'
              : tab === 'Patterns'
                ? 'building'
                : '')
        }
      >
        {access && (
          <div className="warning" role="alert">
            {access}
          </div>
        )}
        <section
          className={'preview' + (live ? ' is-live' : '') + (collapsed ? ' folded' : '')}
          aria-label={watching ? 'House LED output' : 'House preview'}
        >
          {/* The full-screen player uses the same feed. Only paint the visible photo. */}
          {!collapsed && dialog !== 'expand' && photo}
          <div className="overlay row between top">
            {watching ? (
              <div className="glass row player-title">
                <AudioLines />
                {player.status.device ? 'Live output' : 'LED output'}
                {layout.paths.length > 1 && (
                  <label className="output-run" title="Choose where to show the LED output on the photo">
                    <select
                      aria-label="Map LED output to"
                      value={run}
                      onChange={(event) => mapOutput(Number(event.target.value))}
                    >
                      <option value={-1}>All runs</option>
                      {layout.paths.map((_, index) => (
                        <option key={index} value={index}>
                          Run {index + 1}
                        </option>
                      ))}
                    </select>
                    <ChevronDown />
                  </label>
                )}
              </div>
            ) : (
              <>
                <div className="mode glass" role="group" aria-label="Light control">
                  <button
                    aria-pressed={!live}
                    onClick={previewOnly}
                    title={
                      needsLive
                        ? 'Edit without changing the lights'
                        : 'Preview on screen without changing the lights'
                    }
                  >
                    {needsLive ? 'Edit' : 'Preview'}
                  </button>
                  <button
                    className="live-choice"
                    aria-pressed={live}
                    disabled={!controller || !!showPlayer.status.id || (!live && !!sending)}
                    onClick={() => startLive(design)}
                    title={
                      !controller
                        ? 'Connect WLED to use Live edit'
                        : showPlayer.status.id
                          ? 'Stop the playlist or use Apply to lights first'
                          : 'Apply this design now and send edits directly to the lights'
                    }
                  >
                    {sending === 'live' && live ? <LoaderCircle className="spin" /> : <Radio />}Live edit
                  </button>
                </div>
                {compact ? (
                  <>
                    <button
                      className="glass icon fold-preview"
                      aria-label={collapsed ? 'Show preview' : 'Collapse preview'}
                      aria-expanded={!collapsed}
                      onClick={() => setFolded(!folded)}
                    >
                      {collapsed ? <ChevronDown /> : <ChevronUp />}
                    </button>
                    <button
                      className="glass icon"
                      aria-label="Photo and layout"
                      aria-haspopup="dialog"
                      onClick={() => show('houseTools')}
                    >
                      <Ellipsis />
                    </button>
                  </>
                ) : (
                  <>
                    {watchButton}
                    <button
                      className="glass layout-trigger"
                      aria-label="Edit layout"
                      title="Edit layout"
                      onClick={() => show('editor')}
                    >
                      <Spline />
                      <span>Edit layout</span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
          {!collapsed && (
            <div className="overlay row bottom">
              {pause}
              {!watching && compact && watchButton}
              {!watching && !compact && (
                <button className="glass" onClick={() => show('photo')}>
                  <ImagePlus />
                  {layout.photo ? 'Change photo' : 'Upload photo'}
                </button>
              )}
              <div className="spacer" />
              <button
                className="glass icon"
                title="Expand preview"
                aria-label="Expand preview"
                onClick={() => show('expand')}
              >
                <Maximize />
              </button>
            </div>
          )}
        </section>
        {watching && (
          <>
            <NowPlayingPanel
              {...player}
              controller={controller}
              player={showPlayer}
              explore={() => switchTab('Effects')}
              offline={offline}
              settings={() => {
                show('controller')
                refresh()
              }}
              dim={dim}
              power={powerButton}
              sending={sending}
            >
              {playlist}
            </NowPlayingPanel>
            {loaded && (
              <QuickPicks
                entries={library.entries}
                studio={studio}
                favorite={favorite}
                heart={heart}
                player={showPlayer}
                quick={quick}
                controller={controller}
                paused={paused}
                editing={dialog === 'favorites'}
                edit={() => show('favorites')}
                close={close}
              />
            )}
          </>
        )}
        {!watching && tab !== 'Patterns' && (
          <div className="mobile edit-tools">
            {tab === 'Effects' && manageEffects}
            {tab === 'Controls' ? (
              <button className="outline" onClick={() => switchTab('Effects')}>
                <ArrowLeft />
                Browse effects
              </button>
            ) : (
              <button
                className="outline"
                onClick={() => switchTab(patternActive ? 'Patterns' : 'Controls')}
              >
                <SlidersHorizontal />
                Controls
              </button>
            )}
          </div>
        )}
        {hasPreview &&
          (patternActive ? (
            <PatternBuilder
              key={patternScene}
              pattern={pattern}
              compact={scenes}
              count={count}
              pitch={layout.pitchInches}
              preview={setDragPreview}
              change={setLook}
              live={live}
              sceneActions={sceneActions}
            />
          ) : (
            <Settings
              bank={library.allPalettes}
              effect={effect}
              look={look}
              setLook={setLook}
              sceneActions={sceneActions}
              openPalette={() => show('palette')}
            />
          ))}
        {!watching && tab !== 'Patterns' && (
          <section className="gallery">
            <div className="row between gallery-title">
              {scenes ? (
                <h2>My scenes</h2>
              ) : (
                <>
                  <div className="desktop row">
                    <h2>Effects</h2>
                    {manageEffects}
                  </div>
                  <h2 className="mobile">{effect.name}</h2>
                </>
              )}
              {!scenes && (
                <div className="search">
                  <Search />
                  <input
                    placeholder="Search effects"
                    type="search"
                    aria-label="Search effects"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button aria-label="Clear search" className="icon" onClick={() => setSearch('')}>
                      <X />
                    </button>
                  )}
                </div>
              )}
            </div>
            {!scenes && <p className="mobile-caption">{effect.description}</p>}
            {!scenes && (
              <div className="filters row">
                {categories.map((c) => (
                  <button
                    key={c}
                    className={category === c ? 'chosen' : ''}
                    aria-pressed={category === c}
                    onClick={() => setCategory(c)}
                  >
                    {c === 'Favorites' && <Heart />}
                    {c}
                  </button>
                ))}
              </div>
            )}
            <div className="grid">
              {scenes
                ? studio.scenes.map((scene) => (
                    <div className="tile scene" key={scene.id}>
                      <button className="select" onClick={() => choose(scene.look, scene)}>
                        <Lights look={scene.look} paused={paused} />
                        <strong>{scene.name}</strong>
                        <small>
                          {'blocks' in scene.look
                            ? 'Pattern'
                            : scene.look.native || effectOf(scene.look.fx).name}
                        </small>
                      </button>
                      <button
                        className="icon favorite"
                        aria-label={'Delete ' + scene.name}
                        onClick={() => {
                          setDeleting(scene.id)
                          show('delete')
                        }}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  ))
                : filtered.map((e) => (
                    <div key={e.id} className={'tile ' + (e.id === look.fx ? 'selected' : '')}>
                      <button
                        className="select"
                        aria-pressed={e.id === look.fx}
                        onClick={() => {
                          if (look.fx !== e.id || look.native !== (e.meta ? e.name : undefined))
                            choose(makeLook(e, library.allPalettes, look.bri))
                          else if (live) edit(look)
                        }}
                      >
                        <Lights look={previews.get(e.id)!} paused={paused} />
                        <strong>{e.name}</strong>
                      </button>
                      <button
                        className="icon favorite"
                        aria-label={'Favorite ' + e.name}
                        aria-pressed={favorite.includes(e.id)}
                        onClick={() => heart(e.id)}
                      >
                        <Heart fill={favorite.includes(e.id) ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  ))}
            </div>
            {scenes && !studio.scenes.length && (
              <div className="empty">
                <Bookmark />
                <h3>Save your first scene</h3>
                <p>Save an effect or pattern with its colors and brightness for next time.</p>
                <button className="outline" onClick={() => saveScene(false)}>
                  Save current design
                </button>
              </div>
            )}
            {!scenes && !filtered.length && (
              <div className="empty">
                <p>
                  {!visibleEffects.length
                    ? 'No effects shown. Choose some in Manage effects.'
                    : category === 'Favorites' && !favorite.length
                      ? 'Tap the heart on an effect to keep it here.'
                      : 'No matching effects.'}
                </p>
                <button
                  className="outline"
                  onClick={() => {
                    if (!visibleEffects.length) manage('effects')
                    setCategory('All')
                    setSearch('')
                  }}
                >
                  {visibleEffects.length ? 'Show all effects' : 'Open Effect Library'}
                </button>
              </div>
            )}
          </section>
        )}
      </main>
      <nav className="mobile row" aria-label="Main">
        {navigation}
      </nav>
      {dialog === 'expand' && (
        <Modal
          title={
            watching
              ? 'Now playing · ' +
                (player.status.device
                  ? player.status.device.on
                    ? player.status.device.effect
                    : 'Lights off'
                  : player.status.message || 'Connecting…')
              : designName + ' preview'
          }
          kind="expanded"
          close={close}
        >
          {photo}
          <div className="row overlay bottom">
            {pause}
            <div className="spacer" />
            <button aria-label="Shrink preview" className="glass icon" onClick={close}>
              <Minimize />
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'houseTools' && (
        <Modal title="Photo and layout" kind="house-tools" close={close}>
          <button className="outline" onClick={() => show('editor')}>
            <Spline /> Edit layout
          </button>
          <button className="outline" onClick={() => show('photo')}>
            <ImagePlus /> {layout.photo ? 'Change photo' : 'Upload photo'}
          </button>
        </Modal>
      )}
      {(dialog === 'photo' || dialog === 'editor') && (
        <Editor
          close={close}
          count={count}
          studio={studio}
          sync={setStudio}
          upload={dialog === 'photo'}
          saved={() => {
            close()
            toast('Layout saved')
          }}
        />
      )}
      {playlistsOpen && (
        <PlaylistBuilder
          view={dialog}
          navigate={show}
          allEffects={library.entries}
          studio={studio}
          layout={layout}
          controller={controller}
          save={setStudio}
          close={close}
          player={showPlayer}
          current={{ look: design, name: designName }}
        />
      )}
      {dialog === 'library' && (
        <EffectLibrary
          initial={libraryTab}
          library={library}
          targetId={controller?.targetId}
          studio={studio}
          sync={setStudio}
          close={close}
          saved={() => {
            close()
            setSearch('')
            setCategory('All')
            toast('Effect Library saved.')
          }}
        />
      )}
      {dialog === 'palette' && (
        <Palettes
          look={look}
          palettes={library.visiblePalettes}
          close={close}
          choose={setLook}
          manage={() => manage('palettes')}
        />
      )}
      {dialog === 'phone' && <TrustedDevices close={close} session={session} />}
      {((onboarding.first && !dialog) || dialog === 'controller') && (
        <Setup
          first={onboarding.first}
          session={session}
          controller={controller}
          checking={checking}
          offline={offline}
          studio={studio}
          sync={setStudio}
          refresh={() => {
            stopLive()
            refresh()
          }}
          close={() => {
            onboarding.finish()
            close()
          }}
        />
      )}
      {(dialog === 'save' || replacing) && (
        <Modal title={replacing ? 'Update scene' : 'Save scene'} close={close} kind="scene-dialog">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit(saveDesign)
            }}
          >
            <p>
              {replacing
                ? 'Update “' +
                  source?.name +
                  '” on all paired devices. Existing playlists keep their own copy.'
                : source
                  ? 'Give this copy a name. The original scene stays the same.'
                  : 'Save ' +
                    (patternActive ? 'this pattern' : effect.name) +
                    ' and its settings for use on paired devices.'}
            </p>
            <label className="label">
              Scene name
              <input
                type="text"
                required
                autoFocus
                maxLength={50}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Christmas Eve"
              />
            </label>
            {replacing && changedElsewhere ? (
              <p role="alert">
                Another device changed or removed this scene. Save as new to keep your edits.
              </p>
            ) : (
              failure
            )}
            <div className="row modal-actions end">
              <button type="button" onClick={close}>
                Cancel
              </button>
              {replacing && changedElsewhere ? (
                <button
                  key="copy"
                  type="button"
                  className="primary"
                  onClick={(event) => {
                    event.preventDefault()
                    setNames({ ...names, [kind + '-new']: name === source?.name ? '' : name })
                    show('save')
                  }}
                >
                  Save as new
                </button>
              ) : (
                <button className="primary" disabled={busy || !name.trim()}>
                  <Bookmark />
                  {replacing ? 'Update scene' : 'Save scene'}
                </button>
              )}
            </div>
          </form>
        </Modal>
      )}
      {dialog === 'discardDesign' && replacement && (
        <Modal title="Discard unsaved scene changes?" kind="draft-confirm" close={close}>
          <p>
            Opening this design will replace your unsaved{' '}
            {'blocks' in replacement.next ? 'pattern' : 'effect'} edits.
            {live && ' Live edit will also send the new design to the lights.'}
          </p>
          <div className="row modal-actions end">
            <button className="outline" onClick={close}>
              Keep editing
            </button>
            <button
              className="danger"
              onClick={() => {
                close()
                choose(replacement.next, replacement.scene, true)
              }}
            >
              {live ? 'Discard and apply' : 'Discard'}
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'delete' && (
        <Modal title="Delete scene?" close={close}>
          <p>
            Delete “{studio.scenes.find((s) => s.id === deleting)?.name}” from PixLlama and paired
            devices?
          </p>
          {failure}
          <div className="row modal-actions end">
            <button onClick={close}>Cancel</button>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                submit(async () => {
                  await update({ action: 'delete', id: deleting })
                  if (deleting === source?.id) setSource(undefined)
                  toast('Scene deleted')
                })
              }
            >
              Delete
            </button>
          </div>
        </Modal>
      )}
      {failed && !dialog && (
        <p className="toast failed" role="alert">
          {storageWarning}
        </p>
      )}
      {notice && (
        <div
          className={'toast row' + (notice.failed ? ' failed' : '')}
          role={notice.failed ? 'alert' : 'status'}
        >
          {notice.failed ? <CircleAlert /> : <Check />}
          {notice.text}
        </div>
      )}
    </PreviewContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(
  <Access>
    {(session) => (
      <DraftSession session={session}>
        <App session={session} />
      </DraftSession>
    )}
  </Access>,
)
