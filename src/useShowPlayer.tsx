import { useCallback, useEffect, useRef, useState } from 'react'
import { Hand, ListMusic, Pause, Play, SkipForward, Square, X } from 'lucide-react'
import { api, type ShowStatus, type Controller } from './model'

export function useShowPlayer(
  controller: Controller | undefined,
  revision: number,
  refresh: () => void,
  sending: boolean,
) {
  const [status, setStatus] = useState<ShowStatus>({})
  const [pendingAction, setPendingAction] = useState('')
  const [failure, setFailure] = useState('')
  const [feedback, setFeedback] = useState('')
  const [stale, setStale] = useState(false)
  const misses = useRef(0)
  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(''), 4000)
    return () => window.clearTimeout(timer)
  }, [feedback])
  const serial = useRef(0)
  const pending = useRef(false)
  const lastRun = useRef<string | undefined>(undefined)
  // Routine ticks share a single read. Commands and explicit conflict recovery
  // can supersede it, so a late reply can never roll back a newer status.
  const reading = useRef<number | undefined>(undefined)
  const poll = useCallback(async (force = false) => {
    if (pending.current || document.hidden || (!force && reading.current === serial.current)) return
    const ticket = ++serial.current
    reading.current = ticket
    const request = new AbortController()
    const deadline = window.setTimeout(() => {
      if (serial.current === ticket) setStale(true)
      request.abort()
    }, 6000)
    try {
      const data = await api<ShowStatus>('show?timing=1', undefined, request.signal)
      if (serial.current !== ticket) return
      misses.current = 0
      setStale(false)
      setStatus((old) => (JSON.stringify(old) === JSON.stringify(data) ? old : data))
      return true
    } catch {
      if (serial.current !== ticket) return
      if (++misses.current >= 2) setStale(true)
      return false
    } finally {
      clearTimeout(deadline)
      if (reading.current === ticket) reading.current = undefined
    }
  }, [])
  const active = !!(status.id || status.override)
  useEffect(() => {
    if (!sending) void poll()
    const timer = window.setInterval(poll, active ? 1000 : 6000)
    const onVisibility = () => void poll(true)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [active, controller?.targetId, sending, poll])
  useEffect(() => {
    if (status.runId && status.runId !== lastRun.current) {
      setFailure('')
      setFeedback('')
    }
    if (status.runId || lastRun.current) refresh()
    lastRun.current = status.runId
  }, [status.runId, status.index, refresh])
  async function command(
    id?: string,
    action?: 'pause' | 'resume' | 'skip' | 'override' | 'resumeSchedule',
    policy?: string,
  ) {
    if (pending.current) return
    pending.current = true
    serial.current++
    setPendingAction(action || (id ? 'start' : 'stop'))
    setFeedback('')
    setFailure('')
    try {
      const result = await api<ShowStatus>(
        'show',
        action
          ? { action, runId: status.runId, step: status.step, overrideId: status.override?.id, policy }
          : id
            ? {
                action: status.id ? 'switch' : 'start',
                runId: status.runId,
                step: status.step,
                id,
                revision,
                count: controller?.count,
                targetId: controller?.targetId,
              }
            : { action: status.id ? 'stop' : 'dismiss', runId: status.runId },
      )
      if (result.offConfirmed !== undefined) {
        setFeedback(
          result.offConfirmed
            ? 'Playlist stopped · Lights off'
            : 'Playback ended · Check the lights in Now playing',
        )
        refresh()
      }
      setStale(false)
      misses.current = 0
      setStatus(result)
    } catch (e) {
      setFailure(
        e instanceof TypeError
          ? !action && !id && status.id
            ? 'Couldn’t confirm stop. Check the connection and light power.'
            : 'Couldn’t confirm playback. Check the connection.'
          : (e as Error).message,
      )
      refresh()
    } finally {
      pending.current = false
      setPendingAction('')
      void poll()
    }
  }
  return {
    status,
    busy: !!pendingAction || sending,
    canPlay:
      !!controller &&
      !sending &&
      !pendingAction &&
      !stale &&
      (!status.id || (status.ready && !status.stopping)),
    stopping: pendingAction === 'stop' && !!status.id,
    failure,
    feedback,
    stale,
    refreshStatus: () => poll(true),
    command,
  }
}
export type ShowPlayer = ReturnType<typeof useShowPlayer>

function time(ms: number) {
  const s = Math.ceil(ms / 1000)
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}

function ScheduleOverride({ player }: { player: ShowPlayer }) {
  const { status, command, busy, stale } = player
  const hold = status.override!
  const disabled = busy || stale || status.stopping
  return (
    <section className="schedule-hold" aria-label="Manual override">
      <div>
        <strong className="row">
          <Hand /> Manual override
        </strong>
        <p>
          {hold.name} paused{hold.remainingMs !== undefined && ' · Resumes in ' + time(hold.remainingMs)}
        </p>
      </div>
      <select
        aria-label="Manual override duration"
        value={hold.policy}
        disabled={disabled}
        onChange={(event) => command(undefined, 'override', event.target.value)}
      >
        <option value="next">Until next scheduled event</option>
        <option value="15">15 minutes</option>
        <option value="30">30 minutes</option>
        <option value="60">1 hour</option>
        <option value="manual">Until I change it</option>
      </select>
      <button
        className="outline"
        disabled={disabled}
        onClick={() => command(undefined, 'resumeSchedule')}
      >
        <Play /> Resume scheduled playlist
      </button>
      <small>Scheduled shutoff still applies.</small>
    </section>
  )
}

export function PlaybackBar({ player, dashboard = false }: { player: ShowPlayer; dashboard?: boolean }) {
  const { status: s, failure, busy, command, feedback } = player
  const message =
    failure ||
    s.error ||
    ((s.id || s.override) && player.stale && 'Reconnecting · Showing last known status')
  const override = s.override && <ScheduleOverride player={player} />
  if (!s.id && !message)
    return (
      override ||
      (feedback ? (
        <p className="show-feedback" role="status">
          {feedback}
        </p>
      ) : null)
    )
  return (
    <>
      <div className="show-status row">
        <ListMusic />
        <div>
          {s.id && (
            <>
              <strong>
                {s.name}
                {!dashboard && (s.paused ? ' is paused' : ' is playing')}
              </strong>
              {s.savedChanges && <span>Playing earlier version</span>}
              {s.automated && <span>Started by automation</span>}
              <span>
                {(s.index ?? 0) + 1} of {s.total} · {s.scene}
                {s.repeats !== 1 ? ' · Pass ' + s.cycle : ''}
                {dashboard && s.paused && ' · Paused'}
              </span>
              {dashboard && (
                <>
                  <div className="cue-time row">
                    <progress
                      aria-label="Current scene progress"
                      max={(s.seconds || 1) * 1000}
                      value={
                        s.remainingMs === undefined
                          ? undefined
                          : Math.max(0, (s.seconds || 1) * 1000 - s.remainingMs)
                      }
                    />
                    {s.remainingMs !== undefined && <time>{time(s.remainingMs)} left</time>}
                  </div>
                  <span>{s.next ? 'Next · ' + s.next : 'Last scene'}</span>
                </>
              )}
            </>
          )}
          {message && <p role="alert">{message}</p>}
        </div>
        {dashboard && s.id && (
          <>
            <button
              className="outline"
              aria-label={s.paused ? 'Resume playlist' : 'Pause playlist'}
              disabled={!s.ready || busy || s.stopping || player.stale}
              onClick={() => command(undefined, s.paused ? 'resume' : 'pause')}
            >
              {s.paused ? <Play /> : <Pause />}
              {s.paused ? 'Resume' : 'Pause'}
            </button>
            <button
              className="outline"
              aria-label="Skip to next scene"
              disabled={!s.next || !s.ready || busy || s.stopping || player.stale}
              onClick={() => command(undefined, 'skip')}
            >
              <SkipForward />
              Skip
            </button>
          </>
        )}
        <button
          className={s.id ? 'outline' : 'icon'}
          disabled={busy || s.stopping}
          aria-label={s.id ? 'Stop playlist and turn lights off' : 'Dismiss playback error'}
          onClick={() => command()}
        >
          {s.id ? (
            <>
              <Square fill="currentColor" />
              {s.stopping || player.stopping ? 'Stopping…' : 'Stop & turn off'}
            </>
          ) : (
            <X />
          )}
        </button>
      </div>
      {override}
    </>
  )
}
