import { useEffect, useState } from 'react'
import { ArrowLeft, Check, Copy, LoaderCircle } from 'lucide-react'
import { api } from './model'
import { Modal } from './components'

type Ports = { https: number; http: number }
type Info = Ports & {
  urls: string[]
  aliases: string[]
  managed: boolean
  editable: boolean
  pending: Ports | null
  redirect: boolean
}

function Address({ url }: { url: string }) {
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let current = true
    import('qrcode')
      .then((m) => m.toDataURL(url, { margin: 4, width: 480 }))
      .then((image) => {
        if (current) setQr(image)
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [url])
  return (
    <div className="net-address">
      <div>
        <small>Studio address</small>
        <a href={url}>{url}</a>
        <button
          className="outline"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url)
              setCopied(true)
              setFailed(false)
            } catch {
              setCopied(false)
              setFailed(true)
            }
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy address'}
        </button>
        {failed && <p role="alert">Select the address above to copy it.</p>}
      </div>
      {qr && <img alt="QR code to open PixLlama" src={qr} />}
    </div>
  )
}

export function Network({ close }: { close: () => void }) {
  const [info, setInfo] = useState<Info>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    let current = true
    api<Info>('network')
      .then((result) => {
        if (current) setInfo(result)
      })
      .catch((e) => {
        if (current) setError(e.message)
      })
    return () => {
      current = false
    }
  }, [])
  async function save(ports: Ports) {
    setBusy(true)
    setError('')
    try {
      setInfo(await api<Info>('network', ports))
      setEditing(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const primary = info?.urls[0]
  const other = info ? [...info.urls.slice(1), ...info.aliases] : []
  const next = info?.pending || info
  return (
    <Modal
      title="Network"
      kind="setup-panel network-panel"
      close={() => {
        if (!busy) close()
      }}
    >
      {!info && !error && <p>Checking addresses…</p>}
      {info && next && (
        <>
          {!editing &&
            (primary ? (
              <>
                <Address url={primary} />
                <p>
                  Scan on the same network to open PixLlama. New browsers still need to sign in or pair.
                </p>
              </>
            ) : (
              <p>
                No network address matches the certificate. Check the server name and certificate on the
                host.
              </p>
            ))}
          {!editing && other.length > 0 && (
            <details className="net-other">
              <summary>Other addresses</summary>
              {other.map((url) => (
                <a key={url} href={url}>
                  {url}
                </a>
              ))}
            </details>
          )}
          <div className="net-ports">
            <div>
              <small>HTTPS</small>
              <strong>{info.https}</strong>
            </div>
            <div>
              <small>HTTP redirect</small>
              <strong>{info.http || 'Off'}</strong>
            </div>
          </div>
          {!!info.http && !info.redirect && (
            <p role="alert">HTTP port {info.http} is unavailable. Use the HTTPS address above.</p>
          )}
          {info.managed ? (
            <p>The server configuration controls the hostname and ports.</p>
          ) : (
            !info.editable && (
              <p>Open Settings on the server at https://localhost:{info.https} to change ports.</p>
            )
          )}
          {info.pending && !editing && (
            <div className="setup-device" role="status">
              <strong>Saved for the next restart</strong>
              <p>
                HTTPS {info.pending.https} · HTTP redirect {info.pending.http || 'off'}
              </p>
              <p>
                Restart PixLlama on the server to switch ports. Update bookmarks and automation links
                afterward.
              </p>
              {primary && (
                <code>{'https://' + new URL(primary).hostname + ':' + info.pending.https}</code>
              )}
              {info.editable && (
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() => save({ https: info.https, http: info.http })}
                >
                  Discard changes
                </button>
              )}
            </div>
          )}
          {info.editable &&
            (editing ? (
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  if (busy) return
                  const data = new FormData(event.currentTarget)
                  save({ https: Number(data.get('https')), http: Number(data.get('http')) })
                }}
              >
                <div className="net-ports">
                  {(['https', 'http'] as const).map((key) => (
                    <label key={key}>
                      {key === 'https' ? 'HTTPS port' : 'HTTP redirect port'}
                      <input
                        type="text"
                        inputMode="numeric"
                        name={key}
                        required
                        pattern="[0-9]{1,5}"
                        defaultValue={next[key]}
                      />
                    </label>
                  ))}
                </div>
                <p>
                  Use different ports from 1024 to 65535. Enter 0 to turn off HTTP redirects. Changes
                  take effect after a server restart.
                </p>
                {error && <p role="alert">{error}</p>}
                <div className="setup-buttons">
                  <button className="primary" disabled={busy}>
                    {busy && <LoaderCircle className="spin" />}Save ports
                  </button>
                  <button
                    type="button"
                    className="quiet"
                    disabled={busy}
                    onClick={() => {
                      setEditing(false)
                      setError('')
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button className="outline setup-wide" disabled={busy} onClick={() => setEditing(true)}>
                Change ports
              </button>
            ))}
        </>
      )}
      {error && !editing && <p role="alert">{error}</p>}
      <button className="setup-back" disabled={busy} onClick={close}>
        <ArrowLeft /> Back to Settings
      </button>
    </Modal>
  )
}
