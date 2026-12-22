import { fileURLToPath } from 'node:url'
import { join, resolve, basename } from 'node:path'
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  rmSync,
  readdirSync,
  lstatSync,
  existsSync,
} from 'node:fs'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { studioDirectory, loadTransport, configuredPorts } from '../transport.mjs'
import { workers } from './worker.mjs'
import { demand, discover, prepare, parseTag } from './releases.mjs'

const base = fileURLToPath(new URL('..', import.meta.url))
const day = 86400000
const files = [
  'studio.json',
  'devices.json',
  'admin-login.json',
  'network.json',
  'automation-access.json',
  'controller-url',
  'controller-settings.json',
  'pixel-state.json',
  'playlist-override.json',
]
function reject(message) {
  throw Object.assign(new Error(message), { publicMessage: message })
}
function write(file, buf) {
  const temp = file + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, buf, { flag: 'wx', mode: 0o600, flush: true })
  renameSync(temp, file)
}
function snapshot(dataDir) {
  const copy = {}
  for (const name of files) {
    const file = join(dataDir, name)
    if (!existsSync(file)) continue
    const stat = lstatSync(file)
    demand(stat.isFile() && stat.size < 32_000_000, 'Invalid data file.')
    copy[name] = readFileSync(file).toString('base64')
  }
  return JSON.stringify(copy)
}
function restore(dataDir, backup) {
  const copy = JSON.parse(readFileSync(backup))
  for (const name of files) {
    if (Object.hasOwn(copy, name)) write(join(dataDir, name), Buffer.from(copy[name], 'base64'))
    else rmSync(join(dataDir, name), { force: true })
  }
}

// One parent owns the release pointer and the single studio process. No root or service manager access.
export function manager({
  dataDir,
  worker,
  find = discover,
  stage = prepare,
  now = Date.now,
  initial,
  rootDir = base,
}) {
  const root = join(dataDir, 'updates')
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const file = join(root, 'state.json')
  const backup = join(root, 'before-update.json')
  const defaults = {
    automatic: false,
    unstable: false,
    checked: 0,
    floor: 0,
    current: initial,
    previous: null,
    available: null,
    queued: null,
    message: '',
    error: '',
  }
  let state = existsSync(file) ? JSON.parse(readFileSync(file)) : defaults
  let phase = 'idle',
    task
  function path(build) {
    demand(build && parseTag(build.tag) && Number.isSafeInteger(build.seq), 'Invalid version.')
    if (!build.dir) return rootDir
    demand(/^build-[a-zA-Z0-9]+$/.test(build.dir), 'Invalid build directory.')
    return join(root, build.dir)
  }
  function save(patch) {
    const next = { ...state, ...patch }
    write(file, JSON.stringify(next))
    state = next
  }
  function clean() {
    const keep = [state.current.dir, state.previous?.dir]
    for (const dir of readdirSync(root)) {
      if (/^build-[a-zA-Z0-9]+$/.test(dir) && !keep.includes(dir))
        rmSync(join(root, dir), { recursive: true, force: true })
    }
  }
  function status() {
    const { current, previous, automatic, unstable, checked, available, queued, error, message } = state
    return {
      managed: true,
      tag: current.tag,
      previous: previous?.tag,
      automatic,
      unstable,
      checked,
      available,
      queued: queued?.action,
      phase,
      error,
      message,
    }
  }
  function failed(message) {
    save({ trial: false, automatic: false, queued: null, available: null, error: message, message: '' })
  }
  async function start() {
    if (state.trial) {
      restore(dataDir, backup)
      failed(
        'The last update was interrupted. The previous version was restored. Automatic updates are off.',
      )
    }
    await worker.start(path(state.current))
    clean()
  }
  async function check() {
    phase = 'checking'
    try {
      const available = await find(state.current, state.unstable, state.floor)
      save({
        available,
        checked: now(),
        error: '',
        message: '',
        queued: available && state.automatic ? { action: 'install', automatic: true } : null,
      })
    } catch {
      save({
        available: null,
        checked: 0,
        error: 'Could not check GitHub for updates. Check the connection and try again.',
      })
    }
  }
  async function install() {
    const restoring = state.queued.action === 'restore'
    const before = state.current
    const target = restoring ? state.previous : state.available
    phase = 'preparing'
    let switched = false
    try {
      // Allow the command response to leave the server before checking for active writes.
      await delay(150)
      if (!(await worker.freeze(true))) {
        save({ message: 'Waiting for playback or a save to finish.' })
        return
      }
      const next = restoring
        ? target
        : { tag: target.tag, seq: target.seq, dir: basename(await stage(root, target)) }
      const dest = path(next)
      if (!(await worker.freeze())) {
        save({ message: 'Waiting for playback or a save to finish.' })
        return
      }
      phase = 'restarting'
      const original = snapshot(dataDir)
      write(backup, original)
      // Save the known-good pointer before stopping. A reboot during trial recovers it first.
      save({ trial: true })
      switched = true
      await worker.stop()
      await worker.start(dest, true)
      demand(snapshot(dataDir) === original, 'Startup changed studio data.')
      save({
        trial: false,
        current: next,
        previous: restoring ? null : before,
        queued: null,
        available: null,
        floor: Math.max(state.floor, before.seq, next.seq),
        automatic: restoring ? false : state.automatic,
        error: '',
        message: restoring
          ? 'Previous version restored. Automatic updates are off.'
          : 'Update installed.',
      })
      switched = false
    } catch (e) {
      if (switched) {
        await worker.stop()
        restore(dataDir, backup)
        await worker.start(path(before))
        failed(
          'The new version failed its health check. Restored ' +
            before.tag +
            '. Automatic updates are off.',
        )
      } else {
        failed(
          (e.message?.startsWith('Release verification') || e.message?.startsWith('Installation blocked')
            ? e.message
            : 'Could not prepare the update or backup.') +
            ' Kept ' +
            before.tag +
            '. Automatic updates are off.',
        )
      }
    } finally {
      if (!state.trial) {
        worker.unfreeze()
        clean()
      }
    }
  }
  let lastTry = 0
  function run(scan) {
    if (task) return task
    lastTry = now()
    task = (async () => {
      if (scan) await check()
      if (state.queued) await install()
    })().finally(() => {
      phase = 'idle'
      task = undefined
    })
    return task
  }
  function tick() {
    if (task) return task
    if (state.queued) return run(false)
    if (
      state.automatic &&
      (!lastTry || now() - lastTry >= day / 24) &&
      (!state.checked || now() - state.checked >= day / 4)
    )
      return run(true)
  }
  function request(command) {
    if (command === undefined) return status()
    if (task) reject('An update operation is already in progress.')
    const { action, tag, hash, key, value } = command || {}
    if (action === 'cancel' && state.queued) {
      save({
        queued: null,
        automatic: state.queued.automatic ? false : state.automatic,
        message: 'Update canceled.',
      })
      return status()
    }
    if (state.queued) reject('Cancel the pending change before continuing.')
    if (
      action === 'preference' &&
      (key === 'automatic' || key === 'unstable') &&
      typeof value === 'boolean'
    ) {
      save({
        [key]: value,
        ...(key === 'unstable' ? { available: null, checked: 0 } : {}),
        message: '',
        error: '',
      })
      if (key === 'unstable' || value) run(true)
    } else if (action === 'check') run(true)
    else if (
      action === 'install' &&
      tag &&
      state.available?.tag === tag &&
      hash === state.available.hash
    ) {
      save({ queued: { action }, error: '', message: '' })
      run(false)
    } else if (action === 'restore' && tag && tag === state.previous?.tag) {
      save({ queued: { action }, error: '', message: '' })
      run(false)
    } else reject('That choice is no longer available. Check for updates again.')
    return status()
  }
  return { start, request, tick, settled: () => task }
}

if (import.meta.main) {
  process.umask(0o077)
  const dataDir = resolve(process.env.STUDIO_DATA_DIR || studioDirectory(base))
  const initial = { tag: 'v' + JSON.parse(readFileSync(join(base, 'package.json'))).version, seq: 0 }
  const ca = loadTransport().issuer?.toString()
  const ports = configuredPorts(dataDir)
  const env = {
    ...process.env,
    PORT: String(ports.https),
    HTTP_REDIRECT_PORT: String(ports.http),
    PIXLLAMA_LOCAL_PORTS: ports.managed ? '0' : '1',
  }
  if (!env.TLS_CERT) {
    const tls = join(studioDirectory(base), 'tls')
    Object.assign(env, {
      TLS_CERT: join(tls, 'cert.pem'),
      TLS_KEY: join(tls, 'key.pem'),
      TLS_ISSUER: join(tls, 'Studio-CA.cer'),
    })
  }
  const worker = workers({
    dataDir,
    ca,
    env,
    request: (action) => app.request(action),
    lost: () => process.exit(1),
  })
  const app = manager({ worker, dataDir, initial })
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.once(sig, async () => {
      await worker.stop()
      process.exit(0)
    })
  await app.start()
  setInterval(() => app.tick(), 30000)
  app.tick()
}
