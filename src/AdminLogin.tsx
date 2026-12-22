import { useEffect, useState } from 'react'
import { ArrowLeft, Check, Eye, EyeOff, LoaderCircle, LockKeyhole } from 'lucide-react'
import { api, unpaired } from './model'
import { Modal } from './components'

function Account() {
  // Let password managers associate the credential with this single local account.
  return <input type="text" name="username" value="admin" readOnly hidden autoComplete="username" />
}
function Password({ label, name, fresh = false }: { label: string; name: string; fresh?: boolean }) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="admin-field">
      <label htmlFor={name} className="label">
        {label}
      </label>
      <div>
        <input
          id={name}
          name={name}
          required
          type={visible ? 'text' : 'password'}
          autoCapitalize="none"
          spellCheck={false}
          autoComplete={fresh ? 'new-password' : 'current-password'}
          maxLength={256}
        />
        <button
          type="button"
          className="icon"
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  )
}

export function AdminPassword({
  close,
  signedIn,
  wizard,
}: {
  close: () => void
  signedIn: boolean
  wizard: boolean
}) {
  const [configured, setConfigured] = useState<boolean>()
  const [url, setUrl] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    api<{ configured: boolean; url?: string }>('admin-password')
      .then((state) => {
        if (!current) return
        setUrl(state.url)
        setConfigured(state.configured)
      })
      .catch((e) => {
        if (current) setError(e.message)
      })
    return () => {
      current = false
    }
  }, [])
  return (
    <Modal
      title="Admin sign-in"
      kind="setup-panel admin-panel"
      close={() => {
        if (!busy) close()
      }}
    >
      {saved ? (
        <>
          <div className="admin-success" role="status">
            <Check /> Admin password saved
          </div>
          <p>
            Open PixLlama on another browser or phone and sign in with this password. Keep the address
            bookmarked for next time.
          </p>
        </>
      ) : configured === undefined ? (
        !error && <p>Checking sign-in…</p>
      ) : (
        <form
          method="post"
          onSubmit={async (event) => {
            event.preventDefault()
            if (busy) return
            const form = event.currentTarget
            const data = new FormData(form)
            const password = String(data.get('password') || '')
            if ([...password].length < 15 || [...password].length > 128 || !password.trim())
              return setError('Use 15 to 128 characters for the new password.')
            if (password !== data.get('confirm')) return setError('The passwords don’t match.')
            setBusy(true)
            setError('')
            try {
              await api('admin-password', {
                action: configured ? 'change' : 'setup',
                password,
                current: data.get('current'),
              })
              form.reset()
              if (signedIn) unpaired()
              else setSaved(true)
            } catch (e) {
              setError((e as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        >
          <p>
            {configured
              ? 'Changing your password signs out all browsers that used it. QR pairings stay active.'
              : 'Set a password for the local admin account so you can sign in from another browser or phone without a QR code.'}
          </p>
          <Account />
          {configured && <Password name="current" label="Current password" />}
          <Password name="password" label="New password" fresh />
          <p className="admin-hint">Use 15 to 128 characters. Save it in your password manager.</p>
          <Password name="confirm" label="Confirm password" fresh />
          <button className="primary setup-wide" disabled={busy}>
            {busy ? <LoaderCircle className="spin" /> : <LockKeyhole />}
            {configured ? 'Change password' : 'Set admin password'}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {url && (saved || configured) && (
        <div className="admin-address">
          <small>Studio address</small>
          <code>{url}</code>
        </div>
      )}
      <button className="setup-back" disabled={busy} onClick={close}>
        <ArrowLeft /> {wizard ? 'Back to setup' : 'Settings'}
      </button>
    </Modal>
  )
}

function deviceLabel() {
  const agent = navigator.userAgent
  if (/iPhone/.test(agent)) return 'iPhone'
  if (/iPad/.test(agent)) return 'iPad'
  if (/Android/.test(agent)) return 'Android'
  if (/Macintosh/.test(agent)) return 'Mac'
  if (/Windows/.test(agent)) return 'Windows'
  return 'Web browser'
}

export function AdminLogin({ complete }: { complete: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState('')
  return (
    <>
      <h1>Admin sign-in</h1>
      <p>Use your PixLlama password to open this studio.</p>
      <form
        method="post"
        onSubmit={async (event) => {
          event.preventDefault()
          if (busy) return
          const form = event.currentTarget
          const data = new FormData(form)
          setBusy(true)
          setError('')
          try {
            await api('login', {
              password: data.get('password'),
              remember,
              name: String(data.get('device') || '').trim() || deviceLabel(),
            })
            form.reset()
            await complete()
          } catch (e) {
            setError((e as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <Account />
        <Password label="Admin password" name="password" />
        <label className="remember-login">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Remember this browser for 30 days
        </label>
        {remember && (
          <label className="label device-label">
            Browser name
            <input
              type="text"
              name="device"
              defaultValue={deviceLabel()}
              maxLength={48}
              autoComplete="off"
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary full" disabled={busy}>
          {busy ? <LoaderCircle className="spin" /> : <LockKeyhole />}Sign in
        </button>
      </form>
      <details className="trust-setup">
        <summary>Family or guest access</summary>
        <p>
          Ask an administrator for a QR code from Trusted devices. Scan it with this device to open
          PixLlama.
        </p>
      </details>
      <details className="trust-setup">
        <summary>Forgot your password?</summary>
        <p>
          The server owner can reset admin sign-in from the server console. A new QR code for family or
          guest access won’t reset the password.
        </p>
      </details>
    </>
  )
}
