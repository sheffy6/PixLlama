import { useEffect, useRef, type ReactNode } from 'react'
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

export function NowPlayingPanel({
  feed,
  status,
  retry,
  children,
}: ReturnType<typeof useNowPlaying> & { children: ReactNode }) {
  const { device, message, retrying } = status
  return (
    <section aria-label="Now playing" className="playing-panel">
      <div className="row between output-summary">
        <div className="row output-name" role="status">
          <div className={'player-symbol' + (device?.on ? ' lit' : '')}>
            {device ? (
              device.on ? (
                <AudioLines />
              ) : (
                <Power />
              )
            ) : message ? (
              <WifiOff />
            ) : (
              <LoaderCircle className="spin" />
            )}
          </div>
          <div>
            <h2>
              {device
                ? device.on
                  ? device.playlist?.current || device.effect
                  : 'Lights off'
                : message
                  ? retrying
                    ? 'Reconnecting…'
                    : 'Live feed unavailable'
                  : 'Connecting…'}
            </h2>
            <p>
              {device
                ? (device.on && device.playlist?.current ? device.effect : 'WLED') +
                  ' · ' +
                  device.count +
                  ' LEDs'
                : message || 'Waiting for the first frame from WLED'}
            </p>
          </div>
        </div>
        {device ? (
          <div className="row output-stats">
            <span className="row feed-connected">
              <i className="status online" />
              Connected
            </span>
            <span className="row output-brightness" title="Controller brightness">
              <Sun />
              {Math.round((device.brightness * 100) / 255)}%
            </span>
          </div>
        ) : (
          message && (
            <button className="outline" onClick={retry}>
              <RefreshCw />
              Retry
            </button>
          )
        )}
      </div>
      {device && (
        <div className="output-strip">
          <Strip feed={feed} count={device.count} />
          <div className="row between">
            <span>LED 1</span>
            <span>LED {device.count}</span>
          </div>
        </div>
      )}
      {children}
    </section>
  )
}
