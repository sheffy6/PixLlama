import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  Download,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Monitor,
  Power,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  UserRound,
  Users,
} from 'lucide-react'
import { api, studioHeaders, unpaired } from './model'
import { Brand, Modal, Range } from './components'
import { AdminLogin } from './AdminLogin'
import './devices.css'

type Role = 'family' | 'guest' | 'admin'
type Device = { id: string; role: Role; name: string; created: number; expires: number; login?: boolean }
export type Session = { role: 'owner' } | Device
type AccessState = Session | { role: 'unpaired'; adminLogin: boolean }
type DeviceList = { devices: Device[]; pending: string | null; urls: string[]; issuer?: string }
type Invite = { id: string; urls: string[]; expires: number }
const label = (role: Role) => ({ family: 'Family', guest: 'Guest', admin: 'Administrator' })[role]
function date(time: number) {
  return new Date(time).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}
function cancel(id: string) {
  return fetch('/api/cancel', {
    method: 'POST',
    headers: { ...studioHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
    keepalive: true,
  })
}
export function TrustedDevices({ close, session }: { close: () => void; session: Session }) {
  const [list, setList] = useState<DeviceList>()
  const [role, setRole] = useState<Role>('family')
  const [removing, setRemoving] = useState<Device>()
  const [invite, setInvite] = useState<Invite>()
  const [select, setSelect] = useState(0)
  const [qr, setQr] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now)
  const active = useRef<string | undefined>(undefined)
  const mounted = useRef(true)
  const ticket = useRef(0)
  async function refresh() {
    const call = ++ticket.current
    try {
      const data = await api<DeviceList>('devices')
      if (call !== ticket.current) return
      setList(data)
      if (active.current && data.pending !== active.current) {
        active.current = undefined
        setInvite(undefined)
        setQr('')
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    mounted.current = true
    void refresh()
    const resume = () => {
      mounted.current = true
      void refresh()
    }
    window.addEventListener('pageshow', resume)
    const discard = () => {
      mounted.current = false
      if (active.current) void cancel(active.current).catch(() => {})
    }
    window.addEventListener('pagehide', discard)
    return () => {
      window.removeEventListener('pagehide', discard)
      window.removeEventListener('pageshow', resume)
      discard()
    }
  }, [])
  useEffect(() => {
    if (!invite) return
    const tick = setInterval(() => setNow(Date.now()), 1000)
    const poll = setInterval(refresh, 1800)
    return () => {
      clearInterval(tick)
      clearInterval(poll)
    }
  }, [invite])
  useEffect(() => {
    setQr('')
    if (!invite) return
    let current = true
    import('qrcode')
      .then((m) => m.toDataURL(invite.urls[select], { margin: 4, width: 512 }))
      .then((src) => {
        if (current) setQr(src)
      })
      .catch(() => setError('Could not create the QR image. Try again.'))
    return () => {
      current = false
    }
  }, [invite, select])
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function create() {
    void run(async () => {
      ++ticket.current
      const data = await api<Invite>('invite', { role })
      if (!mounted.current) {
        await cancel(data.id)
        return
      }
      active.current = data.id
      setSelect(0)
      setNow(Date.now())
      setInvite(data)
    })
  }
  async function download() {
    const res = await fetch('/api/issuer', { headers: studioHeaders() })
    if (!res.ok) throw new Error('Could not download the public certificate.')
    const url = URL.createObjectURL(await res.blob())
    const link = document.createElement('a')
    link.href = url
    link.download = 'Studio-CA.cer'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 20000)
  }
  const left = invite ? Math.max(0, Math.ceil((invite.expires - now) / 1000)) : 0
  return (
    <Modal
      title={removing ? 'Remove access?' : invite ? 'Pair a device' : 'Trusted devices'}
      close={close}
      kind="devices"
    >
      {removing ? (
        <>
          <p>
            <strong>{removing.name}</strong> will lose access immediately.{' '}
            {removing.login
              ? 'It can sign in again with the admin password.'
              : 'You can pair it again with a new QR code.'}
          </p>
          <div className="row modal-actions">
            <button className="outline" disabled={busy} onClick={() => setRemoving(undefined)}>
              Cancel
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api('revoke', { id: removing.id })
                  setRemoving(undefined)
                  await refresh()
                })
              }
            >
              Remove access
            </button>
          </div>
        </>
      ) : invite ? (
        <div className="invitation">
          <p>Scan on the same Wi-Fi, open the link in your browser, and name the device.</p>
          <div className="qr">
            {qr && left > 0 ? (
              <img src={qr} alt="Single-use pairing code" />
            ) : left > 0 ? (
              <LoaderCircle className="spin" />
            ) : (
              <p>Code expired</p>
            )}
          </div>
          <div className="row between code-info">
            <span className="row">
              <ShieldCheck />
              {label(role)} · One use
            </span>
            <strong>
              {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
            </strong>
          </div>
          {invite.urls.length > 1 ? (
            <select
              aria-label="Network address"
              value={select}
              onChange={(e) => {
                setQr('')
                setSelect(+e.target.value)
              }}
            >
              {invite.urls.map((url, index) => (
                <option value={index} key={index}>
                  {new URL(url).origin}
                </option>
              ))}
            </select>
          ) : (
            <p className="note">{new URL(invite.urls[0]).origin}</p>
          )}
          <p className="note">
            Leave this window open until pairing finishes. Keep the QR code private.
          </p>
          <button
            className="outline full"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api('cancel', { id: invite.id })
                await refresh()
              })
            }
          >
            Cancel pairing
          </button>
        </div>
      ) : (
        <>
          <div className="device-entry row">
            <span className="device-glyph">
              <Monitor />
            </span>
            <div className="device-text">
              <strong>{session.role === 'owner' ? 'This computer' : session.name}</strong>
              <p>
                {session.role === 'owner'
                  ? 'Owner · Manages access'
                  : 'Administrator · Until ' + date(session.expires)}
              </p>
            </div>
            <span className="secure-badge row">
              <LockKeyhole />
              {location.protocol === 'https:' ? 'HTTPS' : 'Local only'}
            </span>
          </div>
          {list?.devices
            .filter((device) => session.role === 'owner' || device.id !== session.id)
            .map((device) => (
              <div className="device-entry row" key={device.id}>
                <span className="device-glyph">
                  <Smartphone />
                </span>
                <div className="device-text">
                  <strong>{device.name}</strong>
                  <p>
                    {device.login ? 'Admin sign-in' : label(device.role)} · Until {date(device.expires)}
                  </p>
                </div>
                {(session.role === 'owner' || device.role !== 'admin' || device.login) && (
                  <button
                    className="remove"
                    aria-label={'Remove ' + device.name}
                    onClick={() => setRemoving(device)}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          {list?.urls.length ? (
            <>
              <h3>Pair a device</h3>
              <div className="access-options row">
                <button
                  aria-pressed={role === 'family'}
                  onClick={() => setRole('family')}
                  disabled={busy}
                >
                  <Users />
                  Family
                </button>
                <button aria-pressed={role === 'guest'} onClick={() => setRole('guest')} disabled={busy}>
                  <UserRound />
                  Guest
                </button>
              </div>
              <p className="access-copy">
                {role === 'family'
                  ? 'Family can control the lights and edit your photo, layout, scenes, and playlists for 180 days. They can’t manage controllers, trusted devices, or automation.'
                  : 'A 12-hour remote for power, brightness and saved scenes. Your photo stays private.'}
              </p>
              {list.issuer && (
                <details className="trust-setup">
                  <summary>First time using HTTPS on iPhone or iPad?</summary>
                  <p>
                    Only proceed if you trust PixLlama’s certificate authority. It can issue certificates
                    for other sites too. Never bypass a browser warning.
                  </p>
                  <ol>
                    <li>
                      Download the public certificate and transfer it securely to your iPhone. Check the
                      SHA-256 fingerprint before installing.
                    </li>
                    <li>In Settings, open Profile Downloaded and install the certificate.</li>
                    <li>
                      Open General → About → Certificate Trust Settings and enable full trust for this
                      certificate.
                    </li>
                  </ol>
                  <code>{list.issuer}</code>
                  <button className="outline full" disabled={busy} onClick={() => run(download)}>
                    <Download />
                    Download public certificate
                  </button>
                </details>
              )}
              <button className="primary full" disabled={busy} onClick={create}>
                <QrCode />
                {list.pending ? 'Replace pairing code' : 'Create pairing code'}
              </button>
              <p className="code-hint">Single use · Expires in 5 minutes</p>
            </>
          ) : list ? (
            <p className="note">
              Pairing requires HTTPS on your local network. Check Wi-Fi and the certificate, then restart
              PixLlama.
            </p>
          ) : (
            !error && <p>Loading devices…</p>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Modal>
  )
}

export function SignOut({ login = false }: { login?: boolean }) {
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (!confirm) return
    const timer = setTimeout(() => setConfirm(false), 5000)
    return () => clearTimeout(timer)
  }, [confirm])
  const [error, setError] = useState('')
  return (
    <>
      <button
        className="outline"
        onClick={async () => {
          if (!confirm && !login) {
            setConfirm(true)
            return
          }
          try {
            await api('logout', {})
            unpaired()
          } catch (e) {
            setError((e as Error).message)
          }
        }}
      >
        {confirm ? <Check /> : <LogOut />}
        {login ? 'Sign out' : confirm ? 'Confirm unpair' : 'Unpair'}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  )
}
function AccessCard({ children }: { children: ReactNode }) {
  return (
    <main className="access-page">
      <section className="access-card">
        <Brand />
        {children}
      </section>
    </main>
  )
}
// Scanning a replacement QR in the same tab may only change its fragment.
function takeCode() {
  const code = new URLSearchParams(location.hash.slice(1)).get('pair')
  if (code !== null) history.replaceState(null, '', location.pathname)
  return code
}
export function Access({ children }: { children: (session: Session) => ReactNode }) {
  const [session, setSession] = useState<AccessState>()
  const [pairingCode, setCode] = useState(takeCode)
  useEffect(() => {
    const scan = () => {
      const code = takeCode()
      if (code && session?.role === 'unpaired') {
        setError('')
        setCode(code)
      }
    }
    window.addEventListener('hashchange', scan)
    return () => window.removeEventListener('hashchange', scan)
  }, [session])
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let request = 0
    const refresh = () => {
      const ticket = ++request
      api<AccessState>('session')
        .then((result) => {
          if (ticket !== request) return
          if (result.role !== 'unpaired') setCode(null)
          setSession(result)
        })
        .catch((e) => {
          if (ticket === request) setError(e.message)
        })
    }
    const lock = () => {
      setCode(null)
      setSession(undefined)
      setName('')
      setError('')
      refresh()
    }
    window.addEventListener('studio-unpaired', lock)
    refresh()
    return () => {
      request++
      window.removeEventListener('studio-unpaired', lock)
    }
  }, [])
  useEffect(() => {
    if (!session || session.role === 'owner') return
    let current = true
    const check = async () => {
      if (document.hidden) return
      try {
        const state = await api<AccessState>('session')
        if (!current) return
        if (session.role === 'unpaired') {
          if (state.role !== 'unpaired') {
            setCode(null)
            setError('')
            setSession(state)
          } else if (state.adminLogin !== session.adminLogin) setSession(state)
        } else if (state.role === 'unpaired' || state.role === 'owner' || state.id !== session.id)
          unpaired()
      } catch {
        /* Offline. The server checks every request independently. */
      }
    }
    const timer = setInterval(check, 10000)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      current = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [session])
  if (!session)
    return (
      <AccessCard>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="outline full" onClick={() => location.reload()}>
              <RefreshCw />
              Retry
            </button>
          </>
        ) : (
          <LoaderCircle className="spin" />
        )}
      </AccessCard>
    )
  if (session.role === 'guest') return <Remote device={session} />
  if (session.role !== 'unpaired') return children(session)
  const signIn = session.adminLogin && !pairingCode
  return (
    <AccessCard>
      {!signIn && <div className="access-symbol">{pairingCode ? <ShieldCheck /> : <LockKeyhole />}</div>}
      {signIn ? (
        <AdminLogin
          complete={async () => {
            const state = await api<AccessState>('session')
            if (state.role !== 'admin') throw new Error('Allow cookies and sign in again.')
            setSession(state)
          }}
        />
      ) : (
        <h1>{pairingCode ? 'Pair this device' : 'Pairing required'}</h1>
      )}
      {pairingCode ? (
        <form
          onSubmit={async (event) => {
            event.preventDefault()
            setBusy(true)
            setError('')
            try {
              await api('pair', { code: pairingCode, name })
              setCode(null)
              const state = await api<AccessState>('session')
              if (state.role === 'unpaired')
                throw new Error('Allow cookies in your browser and ask for a new pairing code.')
              setSession(state)
            } catch (e) {
              setError((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <p>Choose a name you’ll recognize in Trusted devices. Access is saved in this browser.</p>
          <label className="label">
            Device name
            <input
              type="text"
              placeholder="My phone"
              required
              autoComplete="off"
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button disabled={busy || !name.trim()} className="primary full">
            {busy ? <LoaderCircle className="spin" /> : <ShieldCheck />}Pair device
          </button>
        </form>
      ) : (
        !signIn && (
          <>
            <p>
              On an administrator’s device, open <strong>Trusted devices</strong> and create a new
              pairing code. Scan it with this device on the same Wi-Fi.
            </p>
            <p className="admin-hint">
              Already an administrator? On a trusted browser, open Settings → Admin sign-in to set a
              password for other devices.
            </p>
          </>
        )
      )}
      {pairingCode && session.adminLogin && (
        <button
          className="quiet full"
          onClick={() => {
            setCode(null)
            setError('')
          }}
        >
          Sign in as administrator
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </AccessCard>
  )
}

type RemoteState = {
  on: boolean
  brightness: number
  effect: string
  scenes: { id: string; name: string }[]
}
function Remote({ device }: { device: Device }) {
  const [data, setData] = useState<RemoteState>()
  const [percent, setPercent] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const ticket = useRef(0)
  async function load() {
    const request = ++ticket.current
    try {
      const next = await api<RemoteState>('remote')
      if (request !== ticket.current) return
      setData(next)
      setPercent(Math.round((next.brightness * 100) / 255))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    void load()
  }, [])
  async function change(path: string, body: object) {
    setBusy(true)
    setError('')
    try {
      await api(path, body)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      await load()
      setBusy(false)
    }
  }
  return (
    <AccessCard>
      <p className="guest-until">Guest · Access until {date(device.expires)}</p>
      <h1>{data ? (data.on ? data.effect : 'Lights off') : 'Light remote'}</h1>
      {data && (
        <>
          <button
            disabled={busy}
            className="primary full"
            onClick={() => change('power', { on: !data.on })}
          >
            <Power />
            {data.on ? 'Turn off' : 'Turn on'}
          </button>
          {data.on && (
            <form
              className="remote-brightness"
              onSubmit={(e) => {
                e.preventDefault()
                void change('remote/brightness', { percent })
              }}
            >
              <Range
                title="Brightness"
                icon={<Sun />}
                min={1}
                value={percent}
                change={setPercent}
                disabled={busy}
              />
              <button
                className="outline"
                aria-label="Set brightness"
                disabled={busy || percent === Math.round((data.brightness * 100) / 255)}
              >
                <Check />
              </button>
            </form>
          )}
          {data.scenes.length > 0 && (
            <>
              <h3>Saved scenes</h3>
              <p>Choosing a scene turns on the lights.</p>
              {data.scenes.map((scene) => (
                <button
                  key={scene.id}
                  className="outline full scene-trigger"
                  disabled={busy}
                  onClick={() => change('remote/scene', { id: scene.id })}
                >
                  {scene.name}
                </button>
              ))}
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="row modal-actions">
        <button
          className="outline"
          disabled={busy}
          onClick={() => {
            setError('')
            void load()
          }}
        >
          <RefreshCw />
          Refresh
        </button>
        <SignOut />
      </div>
    </AccessCard>
  )
}
