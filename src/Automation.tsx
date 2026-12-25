import { useEffect, useState } from 'react'
import { ArrowLeft, Check, Copy, KeyRound } from 'lucide-react'
import { api } from './model'
import { Modal } from './components'

type Access = { id: string | null; urls: string[]; token?: string; created?: number }

function CopyField({
  label,
  value,
  copied,
  onCopy,
}: {
  label: string
  value: string
  copied: boolean
  onCopy: (label: string) => void
}) {
  const [state, setState] = useState('')
  async function copy() {
    setState('')
    onCopy('')
    try {
      await navigator.clipboard.writeText(value)
      onCopy(label)
    } catch {
      setState('Select the text to copy it.')
    }
  }
  return (
    <div className="automation-field">
      <div className="row between">
        <strong>{label}</strong>
        <button
          autoFocus={label === 'Token'}
          className="quiet"
          aria-label={'Copy ' + label}
          onClick={copy}
        >
          {copied ? <Check /> : <Copy />}
          <span role="status">{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <code>{value}</code>
      {state && <p role="status">{state}</p>}
    </div>
  )
}

export function Automation({ close }: { close: () => void }) {
  const [access, setAccess] = useState<Access>()
  const [copied, setCopied] = useState('')
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(''), 3000)
    return () => window.clearTimeout(timer)
  }, [copied])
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
    setCopied('')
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
        Let Home Assistant or Node-RED list playlists, check what’s playing, start a saved playlist, or
        stop playback and turn the lights off.
      </p>
      {access && !url && (
        <div className="setup-device">
          Run PixLlama over HTTPS and open it using its local network address. Your automation system
          must trust its certificate. See the HTTPS setup in the README.
        </div>
      )}
      {access && url && (
        <>
          <div className="setup-device">
            <CopyField label="API URL" value={url} copied={copied === 'API URL'} onCopy={setCopied} />
            {access.token ? (
              <>
                <CopyField
                  label="Token"
                  value={access.token}
                  copied={copied === 'Token'}
                  onCopy={setCopied}
                />
                <p className="setup-warning">
                  Paste and save this token before copying anything else. It’s shown only once.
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
              <p>
                Automation is off. Creating a token lets any client with it on your network control
                playlist playback.
              </p>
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
                  Revoke token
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
              Try GET first to check access and list playlists. To start, POST JSON with the exact
              playlist name.
            </p>
            <code>{'{"action":"start","name":"Winter"}'}</code>
            <p>
              Save the returned <code>playing.runId</code>. A stop with this ID also ends any manual
              override of that schedule.
            </p>
            <code>{'{"action":"stop","runId":"YOUR_RUN_ID"}'}</code>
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
