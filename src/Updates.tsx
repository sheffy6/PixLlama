import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, CheckCircle2, Download, RefreshCw, RotateCcw, ShieldCheck } from 'lucide-react'
import { api } from './model'
import { Modal } from './components'
import './updates.css'

type Status = {
  managed: boolean
  tag: string
  automatic: boolean
  unstable: boolean
  phase: 'idle' | 'checking' | 'preparing' | 'restarting'
  available?: { tag: string; hash: string; notes: string }
  previous?: string
  queued?: 'install' | 'restore'
  checked: number
  message: string
  error: string
}
export function Updates({ close }: { close: () => void }) {
  const [state, setState] = useState<Status>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState('')
  const [changed, setChanged] = useState(false)
  const initial = useRef('')
  const seq = useRef(0)
  async function change(command?: object) {
    const id = ++seq.current
    if (command) setBusy(true)
    try {
      const next = await api<Status>('updates', command)
      if (id !== seq.current) return
      initial.current ||= next.tag
      setChanged(initial.current !== next.tag)
      setState(next)
      setError('')
      setConfirm('')
    } catch (e) {
      if (id === seq.current)
        setError(state?.queued ? 'Reconnecting to PixLlama…' : (e as Error).message)
    } finally {
      if (id === seq.current) setBusy(false)
    }
  }
  const waiting = state?.queued && state.phase === 'idle'
  const working = !!state?.managed && state.phase !== 'idle'
  const locked = busy || working || !!state?.queued
  useEffect(() => {
    void change()
    return () => {
      seq.current++
    }
  }, [])
  useEffect(() => {
    if (busy || (!working && !waiting)) return
    const timer = setInterval(() => void change(), waiting ? 3500 : 1200)
    return () => clearInterval(timer)
  })
  const update = state?.available
  const notice = working
    ? {
        checking: 'Checking for updates…',
        preparing: 'Verifying the release and preparing a backup…',
        restarting: 'Restarting and checking PixLlama…',
        idle: '',
      }[state.phase]
    : waiting
      ? 'Waiting for playback or a save to finish. You can close Settings.'
      : state?.message ||
        (update
          ? 'Update available'
          : state?.checked
            ? 'You’re up to date.'
            : 'Ready to check for updates.')
  function toggle(key: 'automatic' | 'unstable', label: string, hint: string) {
    return (
      <button
        className="update-switch"
        role="switch"
        aria-label={label}
        aria-checked={state?.[key]}
        disabled={locked}
        onClick={() => change({ action: 'preference', key, value: !state?.[key] })}
      >
        <span>
          <strong>{label}</strong>
          <small>{hint}</small>
        </span>
        <span aria-hidden="true" className="update-track" />
      </button>
    )
  }
  return (
    <Modal title="Software updates" kind="setup-panel update-panel" close={close}>
      {state && (
        <>
          <div className="update-version">
            <strong>PixLlama {state.tag}</strong>
            <small>{state.tag.includes('-unstable.') ? 'Unstable' : 'Stable'}</small>
          </div>
          {!state.managed ? (
            <p className="setup-device">
              This copy is running without the update service. Use <code>npm start</code> with a
              production build to manage updates.
            </p>
          ) : (
            <>
              <div className="setup-device">
                <div role="status" className="update-status">
                  {!state.error &&
                    !error &&
                    (working ? (
                      <RefreshCw className="spin" />
                    ) : update ? (
                      <Download />
                    ) : (
                      <CheckCircle2 />
                    ))}
                  {state.error || error || notice}
                </div>
                {!!state.checked && (
                  <p>
                    Last checked{' '}
                    {new Date(state.checked).toLocaleString(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                )}
                {update && !state.queued && (
                  <>
                    <details className="automation-help">
                      <summary>What’s new in {update.tag}</summary>
                      <div className="update-notes">{update.notes || 'No release notes provided.'}</div>
                    </details>
                    <button
                      className="primary setup-wide"
                      disabled={locked}
                      onClick={() => change({ action: 'install', tag: update.tag, hash: update.hash })}
                    >
                      <Download />
                      Update to {update.tag}
                    </button>
                  </>
                )}
                {waiting ? (
                  <button
                    className="outline setup-wide"
                    disabled={busy}
                    onClick={() => change({ action: 'cancel' })}
                  >
                    Cancel pending change
                  </button>
                ) : changed ? (
                  <button className="primary setup-wide" onClick={() => location.reload()}>
                    Reload PixLlama
                  </button>
                ) : (
                  !state.queued && (
                    <button
                      className={(update ? 'quiet' : 'outline') + ' setup-wide'}
                      disabled={locked}
                      onClick={() => change({ action: 'check' })}
                    >
                      <RefreshCw />
                      Check for updates
                    </button>
                  )
                )}
              </div>
              {toggle(
                'automatic',
                'Automatic updates',
                'Check every six hours and install when playback is idle.',
              )}
              {toggle(
                'unstable',
                'Include unstable builds',
                'Get early builds from main. Some features may change or break.',
              )}
              {state.unstable && state.automatic && (
                <p className="update-warning">Unstable builds will install automatically.</p>
              )}
              <p className="update-safety">
                <ShieldCheck />
                PixLlama verifies releases, saves a backup and restarts only when playback is idle.
              </p>
              {state.previous &&
                !locked &&
                (confirm === state.previous ? (
                  <div className="setup-device">
                    <strong>Restore {state.previous}?</strong>
                    <p>
                      Your current scenes, playlists and paired devices stay in place. Automatic updates
                      will turn off.
                    </p>
                    <div className="setup-buttons">
                      <button className="outline" onClick={() => setConfirm('')}>
                        Cancel
                      </button>
                      <button
                        className="outline"
                        onClick={() => change({ action: 'restore', tag: confirm })}
                      >
                        Restore {confirm}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button className="quiet setup-wide" onClick={() => setConfirm(state.previous!)}>
                    <RotateCcw />
                    Restore previous version
                  </button>
                ))}
            </>
          )}
        </>
      )}
      {!state &&
        (error ? (
          <>
            <p role="alert">{error}</p>
            <button onClick={() => change()}>Try again</button>
          </>
        ) : (
          <p role="status">Loading version…</p>
        ))}
      <button className="setup-back" onClick={close}>
        <ArrowLeft /> Settings
      </button>
    </Modal>
  )
}
