import { useCallback, useEffect, useRef, useState } from 'react'
import { ListMusic, Square, X } from 'lucide-react'
import { api, type ShowStatus, type Controller } from './model'

export function useShowPlayer(
  controller: Controller | undefined,
  revision: number,
  refresh: () => void,
  sending: boolean,
) {
  const [status, setStatus] = useState<ShowStatus>({})
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const serial = useRef(0)
  const pending = useRef(false)
  const lastRun = useRef<string | undefined>(undefined)
  const poll = useCallback(async () => {
    if (pending.current || document.hidden) return
    const ticket = ++serial.current
    try {
      const data = await api<ShowStatus>('show')
      if (serial.current !== ticket) return
      setStatus((old) => (JSON.stringify(old) === JSON.stringify(data) ? old : data))
    } catch {
      // A network failure doesn't mean that playback stopped on the server.
    }
  }, [])
  useEffect(() => {
    if (!sending) void poll()
    const timer = window.setInterval(poll, status.id ? 1000 : 6000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [status.id, controller?.targetId, sending, poll])
  useEffect(() => {
    if (status.runId || lastRun.current) refresh()
    lastRun.current = status.runId
  }, [status.runId, status.index, refresh])
  async function command(id?: string) {
    if (pending.current) return
    pending.current = true
    serial.current++
    setBusy(true)
    setFailure('')
    try {
      const result = await api<ShowStatus>(
        'show',
        id
          ? { action: 'start', id, revision, count: controller?.count, targetId: controller?.targetId }
          : { action: status.id ? 'stop' : 'dismiss', runId: status.runId },
      )
      setStatus(result)
    } catch (e) {
      setFailure((e as Error).message)
      refresh()
    } finally {
      pending.current = false
      setBusy(false)
      void poll()
    }
  }
  return { status, busy: busy || sending, failure, command }
}
export type ShowPlayer = ReturnType<typeof useShowPlayer>

export function PlaybackBar({ player }: { player: ShowPlayer }) {
  const { status: s, failure, busy, command } = player
  const message = failure || s.error
  if (!s.id && !message) return null
  return (
    <div className="show-status row">
      <ListMusic />
      <div>
        {s.id && (
          <>
            <strong>{s.name}</strong>
            {s.automated && <span>Started by automation</span>}
            <span>
              {(s.index ?? 0) + 1} of {s.total} · {s.scene}
              {s.repeats !== 1 ? ' · Pass ' + s.cycle : ''}
            </span>
          </>
        )}
        {message && <p role="alert">{message}</p>}
      </div>
      <button
        className={s.id ? 'outline' : 'icon'}
        disabled={busy || s.stopping}
        aria-label={s.id ? 'Stop playlist and turn lights off' : 'Dismiss playback error'}
        onClick={() => command()}
      >
        {s.id ? (
          <>
            <Square fill="currentColor" />
            {s.stopping ? 'Stopping…' : 'Stop & turn off'}
          </>
        ) : (
          <X />
        )}
      </button>
    </div>
  )
}
