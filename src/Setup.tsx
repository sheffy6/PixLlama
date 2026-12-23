import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Cable,
  Check,
  ChevronRight,
  House,
  ImagePlus,
  LoaderCircle,
  LockKeyhole,
  Network as NetworkIcon,
  Radio,
  RefreshCw,
  Download,
  Sparkles,
  Smartphone,
  Spline,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { api, defaults, sample, type Controller, type DeviceInfo, type Layout } from './model'
import { Modal } from './components'
import { Photo } from './Lights'
import { usePreviews } from './preview'
import { Editor } from './Editor'
import { TrustedDevices, SignOut, type Session } from './Devices'
import { Automation } from './Automation'
import { Updates } from './Updates'
import { AdminPassword } from './AdminLogin'
import { Network } from './Network'
import './setup.css'

type Config = { needsSetup: boolean; host: string; forcedPreview: boolean }
type Candidate = { address: string; name: string }
type Step =
  | 'welcome'
  | 'settings'
  | 'controller'
  | 'layout'
  | 'ready'
  | 'pair'
  | 'photo'
  | 'trace'
  | 'automation'
  | 'updates'
  | 'admin'
  | 'network'
const demo = defaults(80, 98)

export function useFirstRun(enabled: boolean) {
  const [first, setFirst] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let active = true
    api<Config>('settings')
      .then((result) => {
        if (active) setFirst(result.needsSetup)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [enabled])
  return { first, finish: () => setFirst(false) }
}

const feedLabels = {
  idle: 'Now playing idle',
  connecting: 'Checking LED feed…',
  live: 'Now playing connected',
  unavailable: 'Now playing unavailable',
}

function Specs({ info }: { info: DeviceInfo }) {
  const feed = info.peek ? (info.feedStatus ?? 'idle') : 'unavailable'
  return (
    <>
      <div className="setup-specs">
        <div>
          <small>LEDs</small>
          <strong>{info.count}</strong>
        </div>
        <div>
          <small>Firmware</small>
          <strong>{info.version}</strong>
        </div>
        <div>
          <small>Segments</small>
          <strong>{info.segments}</strong>
        </div>
      </div>
      <p className={feed === 'unavailable' ? 'setup-warning' : 'spec-line'}>
        {info.rgbw ? 'RGBW' : 'RGB'} · {info.effects} effects · {feedLabels[feed]}
      </p>
      {info.frozen && (
        <p className="setup-warning">
          A segment is frozen in WLED. If another app is holding it, unfreeze it in WLED before applying
          a design.
        </p>
      )}
      {!info.ready && (
        <p className="setup-warning">
          To apply designs, use one full-length, ungrouped segment in WLED and exit real-time input.
        </p>
      )}
    </>
  )
}

type Props = {
  first: boolean
  session: Session
  controller?: Controller
  checking: boolean
  offline: string
  refresh: () => void
  layout: Layout
  saveLayout: (layout: Layout) => Promise<void>
  close: () => void
}

export function Setup({
  first,
  session,
  controller,
  checking,
  offline,
  refresh,
  layout,
  saveLayout,
  close,
}: Props) {
  const manage = session.role === 'owner' || session.role === 'admin'
  const [step, setStep] = useState<Step>(first ? 'welcome' : 'settings')
  const previews = usePreviews()
  const [wizard, setWizard] = useState(first)
  const [config, setConfig] = useState<Config>()
  const [address, setAddress] = useState('')
  const [devices, setDevices] = useState<Candidate[]>([])
  const [searching, setSearching] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [candidate, setCandidate] = useState<DeviceInfo & { address: string }>()
  const [scan, setScan] = useState(0)
  const [sampleChoice, setSampleChoice] = useState(false)
  const count = controller?.count ?? candidate?.count ?? 300

  useEffect(() => {
    if (manage)
      api<Config>('settings')
        .then(setConfig)
        .catch((e) => setError(e.message))
  }, [manage])
  useEffect(() => {
    if (step !== 'controller' || !manage || config?.forcedPreview) return
    let alive = true
    setSearching(true)
    api<{ devices: Candidate[] }>('settings', { action: 'discover' })
      .then((r) => {
        if (alive) setDevices(r.devices)
      })
      .catch(() => {
        if (alive) setDevices([])
      })
      .finally(() => {
        if (alive) setSearching(false)
      })
    return () => {
      alive = false
    }
  }, [step, scan, manage, config?.forcedPreview])
  function go(next: Step) {
    setError('')
    setStep(next)
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function inspect(input: string) {
    setCandidate(undefined)
    setAddress(input)
    run(async () => setCandidate(await api('settings', { action: 'probe', address: input })))
  }
  function save(action: 'connect' | 'disconnect' | 'finish') {
    run(async () => {
      const next = await api<Config>('settings', { action, address: candidate?.address })
      setConfig(next)
      if (action === 'finish') {
        close()
        return
      }
      refresh()
      go(wizard ? 'layout' : 'settings')
    })
  }
  function dismiss() {
    if (busy) return
    if (first && config?.needsSetup !== false) save('finish')
    else close()
  }
  function back() {
    if (!wizard) go('settings')
    else if (step === 'controller') go('welcome')
    else if (step === 'ready') go('layout')
    else go(config?.forcedPreview ? 'welcome' : 'controller')
  }
  if (step === 'automation') return <Automation close={() => go('settings')} />
  if (step === 'updates') return <Updates close={() => go('settings')} />
  if (step === 'network') return <Network close={() => go('settings')} />
  if (step === 'admin')
    return (
      <AdminPassword
        wizard={wizard}
        signedIn={session.role === 'admin' && !!session.login}
        close={() => go(wizard ? 'ready' : 'settings')}
      />
    )
  if (step === 'pair')
    return <TrustedDevices session={session} close={() => go(wizard ? 'ready' : 'settings')} />
  if (step === 'photo' || step === 'trace')
    return (
      <Editor
        count={count}
        upload={step === 'photo'}
        layout={layout}
        close={() => go(wizard ? 'layout' : 'settings')}
        commit={async (d) => {
          await saveLayout(d)
          setSampleChoice(false)
          go(wizard ? 'ready' : 'settings')
        }}
      />
    )
  const title = {
    welcome: 'Welcome to PixLlama',
    settings: 'Settings',
    controller: 'Connect WLED',
    layout: 'Map your lights',
    ready: 'You’re all set',
  }[step]
  const preview = step === 'welcome' || step === 'layout' || step === 'ready'
  const current = step === 'welcome' || sampleChoice ? sample : layout
  const progress = step === 'controller' ? 1 : step === 'layout' ? 2 : 3
  return (
    <Modal key={step} title={title} kind={'setup-panel setup-' + step} close={dismiss}>
      {wizard && step !== 'welcome' && (
        <div className="setup-progress" aria-label={'Step ' + progress + ' of 3'}>
          {[1, 2, 3].map((i) => (
            <span key={i} className={i <= progress ? 'reached' : ''} />
          ))}
        </div>
      )}
      {preview && (
        <div className="setup-image">
          <Photo
            layout={current}
            count={count}
            paused={matchMedia('(prefers-reduced-motion: reduce)').matches}
            look={demo}
          />
          {step === 'welcome' && <img className="welcome-mark" src="/mark.svg" alt="" />}
        </div>
      )}
      {step === 'welcome' && (
        <>
          <h3>See your lights before you switch them on.</h3>
          <p>
            Connect WLED, trace a photo and try a scene. Your lights stay as they are until you choose to
            play or apply a design.
          </p>
          <button
            className="primary setup-wide"
            disabled={busy || !config}
            onClick={() => go(config?.forcedPreview ? 'layout' : 'controller')}
          >
            Get started <ArrowRight />
          </button>
          <button className="setup-wide quiet" disabled={busy} onClick={() => save('finish')}>
            Explore the demo
          </button>
        </>
      )}
      {step === 'settings' && (
        <>
          <div className="setup-device">
            <div className="row">
              {controller ? <Wifi /> : <WifiOff />}
              <div className="spacer">
                <strong>{controller?.name || 'WLED controller'}</strong>
                <p>{controller?.host || config?.host || 'Preview only'}</p>
              </div>
              <button
                className="icon"
                aria-label="Refresh controller"
                onClick={refresh}
                disabled={checking}
              >
                <RefreshCw className={checking ? 'spin' : ''} />
              </button>
            </div>
            {controller ? (
              <>
                <Specs info={controller} />
                <p>Light output · {controller.on ? controller.effect : 'Off'}</p>
              </>
            ) : (
              <p>
                {config?.host
                  ? offline || 'Checking controller…'
                  : config?.forcedPreview
                    ? 'This server is set to preview-only mode.'
                    : 'Preview with simulated lights, or connect a WLED controller.'}
              </p>
            )}
            {manage && config && !config.forcedPreview && (
              <div className="setup-buttons">
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() => {
                    setCandidate(undefined)
                    setAddress('')
                    go('controller')
                  }}
                >
                  {config.host ? 'Change controller' : 'Connect WLED'}
                </button>
                {config.host && (
                  <button className="quiet" disabled={busy} onClick={() => save('disconnect')}>
                    Disconnect
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="setup-links">
            <button onClick={() => go('trace')}>
              <Spline />
              Edit layout{' '}
              <small>
                {layout.paths.length} {layout.paths.length === 1 ? 'run' : 'runs'}
              </small>
              <ChevronRight />
            </button>
            <button onClick={() => go('photo')}>
              <ImagePlus />
              {layout.photo ? 'Change photo' : 'Upload photo'}
              <ChevronRight />
            </button>
            {manage && (
              <>
                {location.protocol === 'https:' && (
                  <button onClick={() => go('admin')}>
                    <LockKeyhole />
                    Admin sign-in
                    <ChevronRight />
                  </button>
                )}
                <button onClick={() => go('pair')}>
                  <Smartphone />
                  Trusted devices
                  <ChevronRight />
                </button>
                <button onClick={() => go('automation')}>
                  <Cable />
                  Automation
                  <ChevronRight />
                </button>
                {location.protocol === 'https:' && (
                  <button onClick={() => go('network')}>
                    <NetworkIcon />
                    Network
                    <ChevronRight />
                  </button>
                )}
                <button onClick={() => go('updates')}>
                  <Download />
                  Software updates
                  <ChevronRight />
                </button>
                <button
                  onClick={() => {
                    setWizard(true)
                    go('welcome')
                  }}
                >
                  <House />
                  Run setup again
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
          <div className="setup-device preview-setting">
            <button
              type="button"
              role="switch"
              aria-label="WLED previews"
              aria-checked={previews.enabled}
              onClick={previews.toggle}
            >
              <Sparkles /> WLED previews <span>{previews.enabled ? 'On' : 'Off'}</span>
            </button>
            <p>
              {previews.failed
                ? 'The engine couldn’t start. Basic previews are available. Switch off and on to retry.'
                : 'Run WLED effects in this browser. Switch off to use basic previews.'}
            </p>
            <a href="/assets/wled/about.html" target="_blank" rel="noopener noreferrer">
              WLED 16.0.1 · Source and licenses
            </a>
          </div>
          {session.role !== 'owner' && <SignOut login={session.login} />}
        </>
      )}
      {step === 'controller' && (
        <>
          <p>
            Choose a controller on the same network as PixLlama. Checking a controller only reads its
            status.
          </p>
          <div className="setup-discovery">
            <div className="row between">
              <strong className="row">
                {searching ? <LoaderCircle className="spin" /> : <Radio />}
                {searching ? 'Finding WLED…' : 'Nearby controllers'}
              </strong>
              <button
                className="icon"
                aria-label="Search again"
                disabled={searching || busy}
                onClick={() => setScan((n) => n + 1)}
              >
                <RefreshCw />
              </button>
            </div>
            {!searching && !devices.length && (
              <p>No controllers found. Try the address shown in WLED.</p>
            )}
            {devices.map((d) => (
              <button
                className="setup-candidate"
                key={d.address}
                disabled={busy}
                onClick={() => inspect(d.address)}
              >
                <Wifi />
                <span>{d.name}</span>
                <small>{d.address}</small>
                <ChevronRight />
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              inspect(address)
            }}
          >
            <label className="label" htmlFor="controller-address">
              Controller address
            </label>
            <div className="row manual-address">
              <input
                type="text"
                id="controller-address"
                autoComplete="off"
                spellCheck={false}
                autoCapitalize="none"
                placeholder="wled.local or local IP"
                value={address}
                disabled={busy}
                onChange={(e) => {
                  setCandidate(undefined)
                  setError('')
                  setAddress(e.target.value)
                }}
              />
              <button className="outline" disabled={!address.trim() || busy}>
                {busy ? <LoaderCircle className="spin" /> : 'Check'}
              </button>
            </div>
          </form>
          {candidate && (
            <div className="setup-device">
              <strong className="row">
                <Check />
                {candidate.name}
              </strong>
              <Specs info={candidate} />
              <button className="primary setup-wide" disabled={busy} onClick={() => save('connect')}>
                Connect controller <ArrowRight />
              </button>
            </div>
          )}
          {wizard && (
            <button className="setup-wide quiet" disabled={busy} onClick={() => go('layout')}>
              {config?.host ? 'Keep current controller' : 'Continue in preview mode'}
            </button>
          )}
        </>
      )}
      {step === 'layout' && (
        <>
          <p>
            Upload a photo and tap the corners in wiring order. Use a new run for each gap without
            lights.
          </p>
          <button className="primary setup-wide" onClick={() => go('photo')}>
            <ImagePlus />
            Upload photo
          </button>
          <button className="outline setup-wide" onClick={() => go('trace')}>
            <Spline />
            {layout.photo ? 'Edit current layout' : 'Trace the sample house'}
          </button>
          <button
            className="setup-wide quiet"
            onClick={() => {
              setSampleChoice(layout === sample)
              go('ready')
            }}
          >
            {layout === sample ? 'Use sample house' : 'Keep my layout'}
          </button>
        </>
      )}
      {step === 'ready' && (
        <>
          <h3>{config?.host ? 'Connected to ' + config.host : 'Preview mode'}</h3>
          <p>
            {count} LEDs · {layout.paths.length} {layout.paths.length === 1 ? 'run' : 'runs'}.
            {location.protocol === 'https:'
              ? ' Use an admin password for your own browsers and QR codes for family or guests. You can set these up later in Settings.'
              : ' Enable HTTPS to set up admin sign-in and pair devices.'}
          </p>
          {manage && location.protocol === 'https:' && (
            <button className="outline setup-wide" onClick={() => go('admin')}>
              <LockKeyhole />
              Admin sign-in
            </button>
          )}
          <button className="outline setup-wide" onClick={() => go('pair')}>
            <Smartphone />
            Pair a device
          </button>
          <button className="primary setup-wide" disabled={busy} onClick={() => save('finish')}>
            Open PixLlama <ArrowRight />
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {step !== 'settings' && step !== 'welcome' && (
        <button className="setup-back" disabled={busy} onClick={back}>
          <ArrowLeft />
          Back
        </button>
      )}
    </Modal>
  )
}
