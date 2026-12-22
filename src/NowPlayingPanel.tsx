import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  LoaderCircle,
  RefreshCw,
  Sun,
  WifiOff,
  Power,
  AudioLines,
  ListMusic,
  Pause,
  Play,
  Hand,
} from 'lucide-react'
import type { PixelFeed, useNowPlaying } from './useNowPlaying'
import type { Controller, Playlist } from './model'
import { Range } from './components'
import { PlaybackBar, type ShowPlayer } from './useShowPlayer'
import type { useController } from './useController'
import './playing.css'

function Strip({ feed, count }: { feed: PixelFeed; count: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    const row = ctx.createImageData(count, 1)
    function draw() {
      const rgb = feed.rgb
      if (!rgb || !feed.brightness || rgb.length !== count * 3) {
        ctx.clearRect(0, 0, count, 1)
        return
      }
      for (let i = 0; i < count; i++) {
        row.data[i * 4] = rgb[i * 3]
        row.data[i * 4 + 1] = rgb[i * 3 + 1]
        row.data[i * 4 + 2] = rgb[i * 3 + 2]
        row.data[i * 4 + 3] = 255
      }
      ctx.putImageData(row, 0, 0)
    }
    draw()
    feed.addEventListener('frame', draw)
    return () => feed.removeEventListener('frame', draw)
  }, [feed, count])
  return <canvas width={count} height={1} ref={ref} aria-label={'WLED colors from LED 1 to ' + count} />
}

export function PlaylistBar({
  device,
  playlist,
  busy,
  pending,
  toggle,
  watching,
}: {
  device: Controller
  playlist: Playlist
  busy: boolean
  pending: boolean
  toggle: () => void
  watching: boolean
}) {
  const { name, override, current, next, seconds } = playlist
  const action = override ? 'Resume playlist' : 'Pause playlist'
  const unavailable = !device.on
    ? 'Turn on the lights first'
    : !playlist.id
      ? 'Save or stop this playlist in WLED'
      : device.segments !== 1 || ['Real-time input', 'Frozen segment'].includes(device.effect)
        ? 'Check segments or real-time input in WLED'
        : ''
  return (
    <section className={'playlist-bar' + (override ? ' manual' : '')} aria-label="Playlist">
      {override ? <Hand /> : <ListMusic />}
      <div className="playlist-text">
        <strong role="status">{override ? 'Manual override' : name}</strong>
        <div>
          {unavailable ||
            (override ? (
              <>{name} paused · Resuming starts from the beginning</>
            ) : (
              <>
                {!watching && current && <span>Now · {current}</span>}
                {next && (
                  <span>
                    Next · {next}
                    {watching && seconds != null && <b> in ~{seconds}s</b>}
                  </span>
                )}
                {!next && (watching || !current) && 'Playing on WLED'}
              </>
            ))}
        </div>
      </div>
      {playlist.id > 0 && (
        <button
          className="outline"
          onClick={toggle}
          disabled={busy || !!unavailable}
          title={
            unavailable ||
            (override ? 'Restart this playlist from the beginning' : 'Keep the current effect running')
          }
          aria-busy={pending}
        >
          {pending ? <LoaderCircle className="spin" /> : override ? <Play /> : <Pause />}
          {action}
        </button>
      )}
    </section>
  )
}

// Keep drag previews local. Commit once on release and drop drafts when the
// run, controller or page changes. A poll must never trigger a light write.
function Dimmer({
  controller,
  dim,
  player,
  disabled,
}: {
  controller: Controller
  dim: ReturnType<typeof useController>['dim']
  player: ShowPlayer
  disabled: boolean
}) {
  const [draft, setDraft] = useState<number>()
  useEffect(() => {
    function cancel() {
      setDraft(undefined)
    }
    document.addEventListener('visibilitychange', cancel)
    return () => document.removeEventListener('visibilitychange', cancel)
  }, [])
  const actual = Math.max(1, Math.round((controller.brightness * 100) / 255))
  return (
    <Range
      title="Brightness"
      min={1}
      value={draft ?? actual}
      icon={<Sun />}
      change={setDraft}
      disabled={disabled}
      cancel={() => setDraft(undefined)}
      commit={() => {
        if (!disabled && draft !== undefined && draft !== actual && !document.hidden)
          void dim(draft, player.status)
        setDraft(undefined)
      }}
    />
  )
}

export function NowPlayingPanel({
  feed,
  status,
  retry,
  children,
  controller,
  offline,
  settings,
  explore,
  power,
  dim,
  player,
  sending,
}: ReturnType<typeof useNowPlaying> &
  Pick<ReturnType<typeof useController>, 'controller' | 'offline' | 'dim' | 'sending'> & {
    children: ReactNode
    settings: () => void
    explore: () => void
    power: ReactNode
    player: ShowPlayer
  }) {
  const { device, message, retrying } = status
  const s = player.status
  const scene = controller?.scene || (!controller?.playlist?.override && controller?.playlist?.current)
  const title = controller
    ? controller.on
      ? scene || controller.effect
      : 'Lights off'
    : offline
      ? 'Controller offline'
      : 'Connecting…'
  return (
    <section aria-label="Now playing" className="playing-panel">
      <div className="row between player-heading">
        <h1 className="row">
          <AudioLines />
          Now playing
        </h1>
        {device && <span className="row feed-connected">Connected</span>}
      </div>
      <div className="row between output-summary">
        <div className="output-name" role="status">
          <h2>{title}</h2>
          {controller && (
            <p>
              {controller.on && scene ? controller.effect + ' · ' : ''}WLED · {controller.count} LEDs
            </p>
          )}
        </div>
        {controller && !s.id && power}
      </div>
      {!controller && offline && (
        <div className="player-problem">
          <p>Preview designs on the house, or connect WLED in Settings to see live output.</p>
          <div className="row">
            <button className="primary" onClick={explore}>
              Explore effects
            </button>
            <button className="outline" onClick={settings}>
              Open settings
            </button>
          </div>
        </div>
      )}
      {controller && message && (
        <div className="player-problem">
          <strong className="row">
            <WifiOff />
            {retrying ? 'Reconnecting…' : 'Live feed unavailable'}
          </strong>
          <p>{message}</p>
          <button className="outline" onClick={retry}>
            <RefreshCw />
            Retry
          </button>
        </div>
      )}
      <PlaybackBar player={player} dashboard />
      {children}
      {controller?.on && (
        <>
          <Dimmer
            key={[controller.targetId, s.runId, s.step].join('/')}
            {...{ controller, dim, player }}
            disabled={!!sending || player.busy || (!!s.id && (!s.ready || !!s.stopping || player.stale))}
          />
          {s.id && <small>Brightness applies to this scene only.</small>}
        </>
      )}
      {device && (
        <div className="output-strip">
          <Strip feed={feed} count={device.count} />
          <div className="row between">
            <span>LED 1</span>
            <span>LED {device.count}</span>
          </div>
        </div>
      )}
    </section>
  )
}
