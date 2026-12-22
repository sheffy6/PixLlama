import { useEffect, useState } from 'react'
import { ArrowLeft, Check, Copy, KeyRound } from 'lucide-react'
import { api } from './model'
import { Modal } from './components'

type Access = { id: string | null; urls: string[]; token?: string; created?: number }

function CopyField({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setState('Copied')
    } catch {
      setState('Select the text to copy it.')
    }
  }
  return (
    <div className="automation-field">
      <div className="row between">
        <strong>{label}</strong>
        <button className="quiet" aria-label={'Copy ' + label} onClick={copy}>
          {state === 'Copied' ? <Check /> : <Copy />}
          <span role="status">{state === 'Copied' ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <code>{value}</code>
      {state && state !== 'Copied' && <p>{state}</p>}
    </div>
  )
}

export function Automation({ close }: { close: () => void }) {
  const [access, setAccess] = useState<Access>()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api<Access>('automation')
      .then((data) => {
        if (active) setAccess(data)
      })
      .catch((e) => {
        if (active) setError(e.message)
      })
    function forget() {
      setAccess((prev) => prev && { ...prev, token: undefined })
    }
    window.addEventListener('pagehide', forget)
    return () => {
      active = false
      window.removeEventListener('pagehide', forget)
    }
  }, [])
  async function change(action: 'create' | 'revoke') {
    setBusy(true)
    setError('')
    try {
      setAccess(await api<Access>('automation', { action, id: access?.id }))
      setConfirm(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const url = access?.urls.find((u) => new URL(u).origin === location.origin) ?? access?.urls[0]
  return (
    <Modal
      title="Automation"
      kind="setup-panel"
      close={() => {
        if (!busy) close()
      }}
    >
      <p>
        Let Home Assistant or Node-RED list playlists, see what’s playing, start a saved playlist and
        stop it with the lights off.
      </p>
      {access && !url && (
        <div className="setup-device">Open PixLlama over LAN HTTPS to enable automation.</div>
      )}
      {access && url && (
        <>
          <div className="setup-device">
            <CopyField label="API URL" value={url} />
            {access.token ? (
              <>
                <CopyField label="Token" value={access.token} />
                <p className="setup-warning">
                  Save this token now. You won’t see it again after you leave.
                </p>
                <button
                  className="setup-wide outline"
                  onClick={() => setAccess({ ...access, token: undefined })}
                >
                  Hide token
                </button>
              </>
            ) : access.id && access.created ? (
              <p className="spec-line" role="status">
                Token active · Created {new Date(access.created).toLocaleDateString()}
              </p>
            ) : (
              <p>Access is off. Anyone with a token on your network can control playlist playback.</p>
            )}
          </div>
          {!access.id ? (
            <button className="primary setup-wide" disabled={busy} onClick={() => change('create')}>
              <KeyRound /> Create token
            </button>
          ) : confirm ? (
            <div className="setup-device">
              <strong>Revoke this token?</strong>
              <p>
                Connected automations will lose access. Any playlist they started will stop advancing and
                the lights will stay as they are.
              </p>
              <div className="setup-buttons">
                <button className="outline" disabled={busy} onClick={() => setConfirm(false)}>
                  Cancel
                </button>
                <button className="outline" disabled={busy} onClick={() => change('revoke')}>
                  Confirm revocation
                </button>
              </div>
            </div>
          ) : (
            !access.token && (
              <button className="outline setup-wide" onClick={() => setConfirm(true)}>
                Revoke token
              </button>
            )
          )}
          <details className="automation-help">
            <summary>How to connect</summary>
            <p>
              Send the token in the Authorization header as <code>Bearer YOUR_TOKEN</code>. Keep it out
              of the URL.
            </p>
            <p>
              GET returns saved playlists and playback status. POST sends a JSON command. Use the exact
              name of a saved playlist.
            </p>
            <code>{'{"action":"start","name":"Winter"}'}</code>
            <code>{'{"action":"stop"}'}</code>
          </details>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="setup-back" disabled={busy} onClick={close}>
        <ArrowLeft /> Settings
      </button>
    </Modal>
  )
}
