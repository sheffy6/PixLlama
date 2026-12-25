import http from 'node:http'
import { lookup } from 'node:dns/promises'
import {
  loadTransport,
  configuredPorts,
  localPorts,
  privateIp,
  redirectServer,
  studioDirectory,
  studioListener,
} from './transport.mjs'
import { trustedDevices } from './trusted-devices.mjs'
import { automationAccess, control, playback } from './automation.mjs'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { resolve, extname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validLook, validVisibility, discoverLibrary, paletteColors } from './src/catalog.mjs'
import { lightOutput } from './controller.mjs'
import { configuration, details } from './setup.mjs'
import { createPlayer, editShows, importShows, paletteBank } from './shows.mjs'
import { createPeek } from './now-playing.mjs'
import { bridge } from './updates/ipc.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const dist = resolve(root, 'dist')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.tgz': 'application/gzip',
  '.txt': 'text/plain; charset=utf-8',
  '.tsv': 'text/plain; charset=utf-8',
}
const fail = (status, message, apiCode) => {
  throw Object.assign(new Error(message), { status, apiCode })
}
async function body(req, limit = 16384) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail(415, 'JSON required.')
  const parts = []
  let length = 0
  for await (const chunk of req) {
    if ((length += chunk.length) > limit)
      fail(413, limit === 6200000 ? 'Photo too large. Choose a smaller image.' : 'Request too large.')
    parts.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString())
  } catch {
    fail(400, 'Invalid request.')
  }
}

function validateLayout(layout) {
  if (
    !layout ||
    (layout.photo !== null &&
      !(
        typeof layout.photo === 'string' &&
        layout.photo.length < 6_000_000 &&
        /^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(layout.photo)
      ))
  )
    return false
  return (
    (layout.pitchInches === undefined ||
      (Number.isFinite(layout.pitchInches) && layout.pitchInches > 0 && layout.pitchInches <= 120)) &&
    Number.isInteger(layout.shade) &&
    layout.shade >= 0 &&
    layout.shade <= 85 &&
    Array.isArray(layout.paths) &&
    layout.paths.length > 0 &&
    layout.paths.length <= 64 &&
    layout.paths.every(
      (line) =>
        Array.isArray(line) &&
        line.length >= 2 &&
        line.length <= 500 &&
        line.every(
          (p) =>
            Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n) && n >= 0 && n <= 1),
        ),
    )
  )
}

export async function createStudio({
  dataDir = studioDirectory(),
  controller,
  dev = false,
  tls,
  ports,
  network,
  updates = bridge(),
} = {}) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 })
  // A new installation stays in preview until the owner supplies a controller.
  if (controller === undefined) {
    try {
      controller = await readFile(resolve(dataDir, 'controller-url'), 'utf8')
    } catch (err) {
      if (err.code !== 'ENOENT') throw err
    }
  }
  controller = controller?.trim().replace(/\/+$/, '')
  const trust = trustedDevices(dataDir)
  const automation = automationAccess(dataDir)
  const hosts = tls?.hosts ?? []
  const projectFile = resolve(dataDir, 'studio.json')
  let project,
    existing = true
  try {
    project = JSON.parse(await readFile(projectFile, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    existing = false
    project = { revision: 0, layout: null, scenes: [] }
  }
  let saving = false
  async function save(update) {
    if (saving || update.revision !== project.revision)
      fail(
        409,
        'Changes were saved on another device. Refresh and try again.',
        saving ? 'STUDIO_BUSY' : 'STALE_REVISION',
      )
    const next = { ...project, revision: project.revision + 1 }
    if (update.action === 'layout') {
      if (!validateLayout(update.layout)) fail(400, 'Check the photo and finish tracing each run.')
      next.layout = update.layout
    } else if (update.action === 'library') {
      if (!validVisibility(update.library)) fail(400, 'Check the Effect Library settings.')
      next.library = update.library
    } else if (update.action === 'save' || update.action === 'updateScene') {
      const { name, look, id } = update
      if (typeof name !== 'string' || !name.trim() || name.length > 50 || !validLook(look))
        fail(400, 'Check your scene settings.')
      if (update.action === 'updateScene') {
        const index = project.scenes.findIndex((s) => s.id === id)
        if (index < 0) fail(404, 'This scene was removed. Save your edits as a new scene.')
        next.scenes = project.scenes.with(index, { id, name: name.trim(), look })
      } else {
        if (project.scenes.length >= 200)
          fail(400, 'Scene limit reached (200). Delete a scene to make room.')
        next.scenes = [{ id: randomUUID(), name: name.trim(), look }, ...project.scenes]
      }
    } else if (update.action === 'delete') {
      next.scenes = project.scenes.filter((s) => s.id !== update.id)
    } else if (['savePlaylist', 'deletePlaylist'].includes(update.action)) {
      const running = active.player.status()
      if (update.action === 'deletePlaylist') {
        if (running.override?.playlistId && running.override.playlistId === update.id)
          fail(409, 'End the scheduled override before deleting this playlist.', 'PLAYLIST_ACTIVE')
        if (running.id && running.id === update.id)
          fail(409, 'Stop this playlist before deleting it.', 'PLAYLIST_ACTIVE')
      } else if (running.id && running.id === update.list?.id && update.forRun !== running.runId) {
        fail(
          409,
          'Playback changed. Check the current playlist and save again for next play.',
          'PLAYBACK_CHANGED',
        )
      }
      // editShows replaces the saved entry. The player keeps the original
      // list for every cue and repeat until this run ends.
      next.playlists = editShows(project.playlists, update)
    } else fail(400, 'Unknown action.')
    saving = true
    try {
      await writeFile(projectFile + '.tmp', JSON.stringify(next), { mode: 0o600 })
      await rename(projectFile + '.tmp', projectFile)
      project = next
      return project
    } finally {
      saving = false
    }
  }
  const setup = await configuration(dataDir, controller, existing, network)
  async function target(controller) {
    const targetId = randomUUID()
    // Pending polls describe the state at request time. Invalidate the shared
    // poll after a write or notification so later callers cannot inherit it.
    let reading,
      version = 0
    function invalidate() {
      reading = undefined
      version++
    }
    async function wled(payload, presets = false, page) {
      const before = version
      if (!controller) fail(503, 'No controller connected. Connect WLED in Settings or set WLED_URL.')
      const reconcile = presets ? null : peek.beginRequest()
      try {
        const endpoint = new URL(
          controller +
            (page !== undefined
              ? '/json/palx?page=' + page
              : presets === 'gamma'
                ? '/settings/s.js?p=2'
                : presets === 'metadata'
                  ? '/json/fxdata'
                  : presets
                    ? '/presets.json'
                    : payload
                      ? '/json/state'
                      : '/json'),
        )
        // macOS can wait several seconds for an IPv6 response from IPv4-only
        // mDNS boards. Resolve each time so the address can change via DHCP.
        if (endpoint.protocol === 'http:' && endpoint.hostname.endsWith('.local')) {
          endpoint.hostname = (await lookup(endpoint.hostname, { family: 4 })).address
        }
        const res = await fetch(endpoint, {
          method: payload ? 'POST' : 'GET',
          redirect: 'error',
          signal: AbortSignal.timeout(presets === 'gamma' ? 1400 : 4000),
          ...(payload && {
            body: JSON.stringify(payload),
            headers: { 'Content-Type': 'application/json' },
          }),
        })
        if (!res.ok) throw new Error()
        if (presets === 'gamma') {
          // WLED exposes its LED settings as form assignments. Extract only
          // this bounded number. Never evaluate or forward the script.
          const value = Number(/d\.Sf\.GV\.value="(\d(?:\.\d{1,2})?)";/.exec(await res.text())?.[1])
          return value >= 1 && value <= 5 ? value : undefined
        }
        const data = await res.json()
        if (payload) invalidate()
        if (payload || version === before) reconcile?.(data, !!payload)
        return data
      } catch {
        fail(
          502,
          payload
            ? 'Couldn’t confirm the change. Check WLED before trying again.'
            : 'Can’t reach WLED. Check Wi-Fi and try again.',
        )
      }
    }
    function read() {
      if (!reading) {
        const poll = wled()
          .then((device) => {
            if (reading === poll) invalidate()
            return device
          })
          .finally(() => {
            if (reading === poll) reading = undefined
          })
        reading = poll
      }
      return reading
    }
    // A separate snapshot for ownership checks. Retry if another observer
    // saw a newer state while the request was in flight.
    async function checkedRead() {
      for (let attempt = 0; attempt < 3; attempt++) {
        const before = version
        const result = await wled()
        if (version === before) {
          invalidate()
          return result
        }
      }
      fail(409, 'The lights are changing. Check Now playing before retrying.')
    }
    const fetchPalettes = (ids) => paletteBank(ids, (i) => wled(null, true, i))
    // Scope the cache to this connection and firmware. Coalesce requests from
    // paired browsers, especially the paged palette reads on small controllers.
    function cached(load) {
      let pending,
        expires = 0,
        version
      return (firmware, refresh = false) => {
        if (
          !pending ||
          version !== firmware ||
          (expires !== Infinity && (refresh || Date.now() >= expires))
        ) {
          expires = Infinity
          version = firmware
          const request = load().then(
            (value) => {
              if (pending === request) expires = Date.now() + 300000
              return value
            },
            (err) => {
              if (pending === request) pending = undefined
              throw err
            },
          )
          pending = request
        }
        return pending
      }
    }
    const getMetadata = cached(async () => {
      const metadata = await wled(null, 'metadata')
      if (!Array.isArray(metadata) || metadata.length === 0)
        fail(502, 'WLED effect details unavailable.')
      return metadata
    })
    const readGamma = cached(() => wled(null, 'gamma'))
    const samples = cached(async () => {
      const bank = new Map()
      const paletteStops = {}
      let pages = 0
      for (let page = 0; page <= pages; page++) {
        const data = await wled(null, true, page)
        if (!Number.isInteger(data?.m) || data.m < 0 || data.m > 32 || !data.p)
          fail(502, 'WLED palette samples unavailable.')
        if (!page) pages = data.m
        for (const [id, stops] of Object.entries(data.p)) {
          const colors = paletteColors(stops)
          const slot = Number(id)
          if (colors && Number.isInteger(slot) && slot >= 6 && slot <= 255) {
            bank.set(slot, colors)
            paletteStops[slot] = stops
          }
        }
      }
      return { bank, paletteStops }
    })
    async function library(refresh, device) {
      const d = device ?? (await read())
      describe(d)
      const metadata = await getMetadata(d.info.ver, refresh).catch(() => null)
      const { bank, paletteStops } = await samples(d.info.ver, refresh).catch(() => ({}))
      const warning = [
        !metadata && 'WLED effect details unavailable.',
        !bank && 'Palette samples unavailable.',
      ]
        .filter(Boolean)
        .join(' ')
      const gamma = await readGamma(d.info.ver, refresh).catch(() => undefined)
      return {
        targetId,
        ...discoverLibrary(d, metadata, bank ?? new Map()),
        paletteStops,
        gamma,
        warning,
      }
    }
    const output = await lightOutput({
      getMetadata,
      dataDir,
      wled,
      read,
      checkedRead,
      fetchPresets: () => wled(null, true),
      fetchPalettes,
    })
    function describe(d, clock) {
      const count = d.info?.leds?.count
      if (
        !Number.isInteger(count) ||
        count <= 0 ||
        !Array.isArray(d.state?.seg) ||
        typeof d.state.on !== 'boolean' ||
        (d.state.on && (!Number.isInteger(d.state.bri) || d.state.bri < 0 || d.state.bri > 255))
      )
        fail(502, 'Unexpected WLED response.')
      const first = d.state.seg[0]
      let effect = d.effects?.[first?.fx] || 'WLED output'
      if (d.info.live) effect = 'Real-time input'
      else if (d.state.seg.length > 1) effect = d.state.seg.length + ' segments'
      else if (first?.frz) effect = output.owns(d) ? 'Custom pattern' : 'Frozen segment'
      const scene = output.identifyScene(d)
      return {
        ...details(d),
        feedStatus: peek.status(count),
        frozen: !!first?.frz && !output.owns(d),
        targetId,
        count,
        segments: d.state.seg.length,
        effect: typeof effect === 'string' ? effect : 'WLED output',
        scene: scene && project.scenes.find((s) => s.id === scene.id && s.look === scene.look)?.name,
        brightness: d.state.on ? d.state.bri : 0,
        on: d.state.on,
        reverse: !!first?.rev,
        host: new URL(controller).host,
        playlist: output.describePlaylist(d, clock),
      }
    }
    const peek = createPeek({
      controller,
      read: output.status,
      describe,
      observe: (d) => {
        invalidate()
        return output.observe(d)
      },
    })
    const player = createPlayer(output, (list) => project.playlists?.includes(list))
    return { output, read, describe, peek, wled, library, targetId, player }
  }
  let active = await target(setup.initial)
  let changing = false
  async function changeController(url, persist) {
    changing = true
    try {
      active.player.stop()
      await active.output.drain()
      const next = await target(url)
      await persist()
      active.peek.close()
      active = next
    } finally {
      changing = false
    }
  }
  const vite = dev
    ? await (
        await import('vite')
      ).createServer({
        server: {
          middlewareMode: true,
          fs: {
            deny: [
              '.env',
              '.env.*',
              '*.{crt,pem}',
              '**/.git/**',
              '**/.pixllama/**',
              '**/.luma/**',
              '**/admin-login.json*',
              '**/network.json*',
            ],
          },
        },
      })
    : null
  const server = tls ? studioListener(tls) : http.createServer()
  const activePorts = ports ?? { https: 0, http: 0, alias: 0, managed: false }
  const settings = localPorts(dataDir, activePorts)
  let redirect, alias
  // The same app and access rules serve both HTTPS addresses. Advertise only
  // the primary port on new invitations and automation links.
  if (tls && !dev) {
    server.once('listening', () => {
      activePorts.https = server.address().port
      if (activePorts.alias) {
        alias = studioListener(tls)
        alias.on('request', (req, res) => server.emit('request', req, res))
        alias.listen(activePorts.alias, '0.0.0.0')
        server.once('close', () => alias.close())
      }
      function listenForBookmarks(port, address, names) {
        const listener = redirectServer(names, activePorts.https)
        listener.on('error', (e) => console.warn('HTTP redirect unavailable on port', port, e.code))
        listener.listen(port, address)
        server.once('close', () => listener.close())
        return listener
      }
      if (activePorts.http) redirect = listenForBookmarks(activePorts.http, '0.0.0.0', hosts)
      if (ports && !ports.managed && ![ports.https, ports.http].includes(4173))
        listenForBookmarks(4173, '127.0.0.1', [])
    })
  }
  server.once('close', () => active.player.stop())
  let writes = 0
  server.once('listening', () =>
    updates.start?.(() => !writes && !saving && !changing && !active.player.automationStatus().runId),
  )
  server.on('request', async (req, res) => {
    const write = req.method === 'POST'
    if (write) writes++
    const json = (obj, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(obj))
    }
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    try {
      const port = req.socket.localPort
      const host = req.headers.host?.toLowerCase()
      const secure = !!req.socket.encrypted
      const origin = (secure ? 'https://' : 'http://') + host
      const address = req.socket.remoteAddress
      const local = ['127.0.0.1', '::1'].includes(address)
      const authority = (name) => name + (port === (secure ? 443 : 80) ? '' : ':' + port)
      const urlsFor = (p) =>
        hosts
          .filter((h) => h !== 'localhost')
          .map((name) => 'https://' + name + (p === 443 ? '' : ':' + p))
      // Never infer ownership from Host or any proxy header alone. A request
      // via the LAN name still needs a session even when sent from the host.
      const owner =
        local && (host === authority('localhost') || (!secure && host === authority('127.0.0.1')))
      const remote =
        secure && !dev && (local || privateIp(address)) && hosts.some((name) => authority(name) === host)
      if (!owner && !remote) fail(403, 'Open the studio at its local address.')
      const { pathname: path, searchParams } = new URL(req.url, origin)
      if (write && updates.blocked()) fail(503, 'PixLlama is restarting. Try again in a moment.')
      if (path === '/api/control') {
        // This is the only endpoint accepting an automation credential.
        // Never infer permission from a local connection or a paired browser.
        if (!remote || req.headers.origin || req.url !== path)
          fail(403, 'Use the local HTTPS automation URL directly.')
        const authorized = automation.authorize(req.headers.authorization)
        const selected = active
        const check = () => {
          authorized()
          if (selected !== active || changing) fail(409, 'The controller changed. Try again.')
        }
        if (req.method === 'POST') {
          const command = await body(req, 1024)
          check()
          if (saving && command?.action === 'start')
            fail(409, 'The studio is saving. Try again.', 'STUDIO_BUSY')
          const result = await control(selected.player, project.playlists, command, check)
          check()
          return json({ ...playback(selected.player, project.playlists), ...result })
        } else if (req.method !== 'GET') fail(405, 'Use GET or POST.')
        check()
        return json(playback(selected.player, project.playlists))
      }
      if (path.startsWith('/api/')) {
        if (req.headers.authorization) fail(401, 'Use automation credentials only with /api/control.')
        // Accept the previous header for open tabs and existing local admin tools.
        const client = req.headers['x-pixllama'] ?? req.headers['x-luma']
        if ((req.headers.origin && req.headers.origin !== origin) || client !== 'studio')
          fail(403, 'Open the studio directly.')
        const get = req.method === 'GET',
          post = req.method === 'POST'
        const device = owner ? null : trust.identify(req)
        if (get && path === '/api/session')
          return json(
            owner
              ? { role: 'owner' }
              : device
                ? trust.summary(device)
                : { role: 'unpaired', adminLogin: trust.configured() },
          )
        if (post && path === '/api/login') {
          if (!remote || owner || !secure || dev || req.url !== path)
            fail(403, 'Sign in using the local HTTPS address.')
          if (device) fail(409, 'This browser already has access. Refresh or sign out first.')
          return json(await trust.signIn(await body(req, 4096), res))
        }
        if (post && path === '/api/pair') {
          if (!remote || owner || !secure) fail(403, 'Open the QR code on the new device.')
          if (device) fail(409, 'This browser is already paired.')
          return json(trust.pair(await body(req, 1024), res))
        }
        const selected = active
        const { output, read, describe, peek, wled, player } = selected
        const check = () => {
          if (selected !== active || (changing && post && path !== '/api/settings'))
            fail(409, 'The controller changed. Refresh and try again.')
          if (!owner) trust.check(device)
        }
        check()
        const input = async (limit) => {
          const data = await body(req, limit)
          check()
          if (data?.targetId && data.targetId !== selected.targetId)
            fail(409, 'The controller changed. Refresh and try again.')
          return data
        }
        if (path === '/api/network') {
          if (!owner && device?.role !== 'admin')
            fail(403, 'Only administrators can view network settings.')
          if (!secure || dev || req.url !== path) fail(403, 'Use HTTPS to view network settings.')
          const { https, http, managed } = activePorts
          if (post) {
            if (managed || !owner) fail(403, 'Change ports on the server.')
            await settings.save(await input(1024), check)
          } else if (!get) fail(405, 'Use GET or POST.')
          return json({
            urls: urlsFor(https),
            aliases: alias?.listening ? urlsFor(activePorts.alias) : [],
            https,
            http,
            redirect: !!redirect?.listening,
            managed,
            editable: owner && !managed,
            pending: settings.pending(),
          })
        }
        if (path === '/api/admin-password') {
          if (!owner && device?.role !== 'admin') fail(403, 'Only administrators can manage sign-in.')
          if (!secure || dev || req.url !== path) fail(403, 'Use HTTPS to manage admin sign-in.')
          if (get) {
            return json({
              configured: trust.configured(),
              url: urlsFor(activePorts.https)[0],
            })
          }
          if (post) {
            const data = await input(4096)
            if (data?.action === 'reset') {
              if (!owner) fail(403, 'Reset admin sign-in from the server console.')
              return json(await trust.resetPassword())
            }
            return json(await trust.password(data, check))
          }
          fail(405, 'Use GET or POST.')
        }
        if (path === '/api/updates') {
          if (!owner && device?.role !== 'admin') fail(403, 'Only administrators can manage updates.')
          if (get) return json(await updates.request())
          if (post) {
            const command = await input(1024)
            if (!command?.action) fail(400, 'Choose an update action.')
            return json(await updates.request(command))
          }
          fail(405, 'Use GET or POST.')
        }
        if (path === '/api/automation') {
          if (!owner && device?.role !== 'admin') fail(403, 'Only administrators can manage automation.')
          const urls =
            secure && !dev ? urlsFor(activePorts.https).map((url) => url + '/api/control') : []
          if (get) return json({ ...automation.summary(), urls })
          if (!urls.length) fail(403, 'Enable HTTPS before managing automation.')
          if (post) {
            const { action, id } = (await input(1024)) || {}
            if (action === 'create') return json({ ...automation.create(), urls })
            if (action === 'revoke') {
              automation.revoke(id)
              player.revokeAutomation()
              return json({ ...automation.summary(), urls })
            }
          }
          fail(400, 'Use create or revoke.')
        }
        if (path === '/api/settings') {
          if (!owner && device?.role !== 'admin')
            fail(403, 'Only administrators can change controllers.')
          if (get) return json(setup.summary())
          if (post) return json(await setup.handle(await input(1024), check, changeController))
        }
        if (post && path === '/api/logout' && device) {
          trust.logout(device, res)
          return json({ ok: true })
        }
        if (
          ['/api/devices', '/api/invite', '/api/cancel', '/api/revoke', '/api/issuer'].includes(path)
        ) {
          if (!owner && device?.role !== 'admin') fail(403, 'Only administrators can manage devices.')
          const urls = urlsFor(activePorts.https)
          if (get && path === '/api/devices')
            return json({ ...trust.list(), urls, issuer: tls?.issuer?.fingerprint256 })
          if (get && path === '/api/issuer' && tls?.issuer) {
            res.writeHead(200, {
              'Content-Type': 'application/x-x509-ca-cert',
              'Content-Disposition': 'attachment; filename="Studio-CA.cer"',
            })
            return res.end(tls.issuer.raw)
          }
          if (post && path === '/api/invite')
            return json(trust.createInvite((await input())?.role, urls, owner))
          if (post && path === '/api/cancel') {
            trust.cancel((await input())?.id)
            return json({ ok: true })
          }
          if (post && path === '/api/revoke') {
            trust.revoke((await input())?.id, owner)
            return json({ ok: true })
          }
          fail(404, 'Unknown request.')
        }
        if (post && path === '/api/power') {
          const on = (await input())?.on
          if (typeof on !== 'boolean') fail(400, 'Choose on or off.')
          player.stop()
          return json(await output.power(on, check))
        }
        if (device?.role === 'guest') {
          if (get && path === '/api/remote') {
            const { on, brightness, effect } = describe(await read())
            check()
            return json({
              on,
              brightness,
              effect,
              scenes: project.scenes.map(({ id, name }) => ({ id, name })),
            })
          }
          if (post && path === '/api/remote/scene') {
            const { id } = (await input()) || {}
            const scene = project.scenes.find((s) => s.id === id)
            if (!scene) fail(404, 'Scene unavailable.')
            const { ok, on, effect, reverse } = await player.takeOver(
              scene.look,
              describe(await read()).count,
              check,
            )
            return json({ ok, on, effect, reverse })
          }
          if (post && path === '/api/remote/brightness') {
            const percent = (await input())?.percent
            if (!Number.isInteger(percent) || percent < 1 || percent > 100)
              fail(400, 'Choose a brightness from 1 to 100%.')
            player.stop()
            return json(await output.brightness(percent, check))
          }
          fail(403, 'Guests can use the remote only.')
        }
        if (path === '/api/revision' && req.method === 'GET') return json({ revision: project.revision })
        if (get && path === '/api/library') {
          const result = await selected.library(searchParams.get('refresh') === '1')
          check()
          return json(result)
        }
        if (path === '/api/studio') {
          if (req.method === 'GET') return json(project)
          if (req.method === 'POST')
            return json(
              await save(
                await input(
                  req.headers['x-layout']
                    ? 6200000
                    : req.headers['x-library']
                      ? 262144
                      : req.headers['x-playlist']
                        ? 131072
                        : 16384,
                ),
              ),
            )
        }
        if (path === '/api/controller' && req.method === 'GET')
          return json(describe(await output.status()))
        if (path === '/api/imports' && get) {
          const device = await read()
          const count = describe(device).count
          const data = await wled(null, true)
          const library = await selected.library(false, device)
          const bank = new Map(
            library.extraPalettes.filter((p) => p.id >= 128).map((p) => [p.id, p.colors]),
          )
          check()
          return json(importShows(data, bank, count, library))
        }
        if (post && path === '/api/brightness') {
          const { percent, targetId, runId, step } = (await input(1024)) || {}
          if (
            targetId !== selected.targetId ||
            !Number.isInteger(percent) ||
            percent < 1 ||
            percent > 100
          )
            fail(400, 'Choose a brightness from 1 to 100% for the connected lights.')
          return json(await player.brightness(percent, runId, step, check))
        }
        if (path === '/api/show') {
          if (get) return json(player.status(searchParams.get('timing') === '1'))
          if (post) {
            const { action, id, count, revision, targetId, runId, step, overrideId, policy } =
              (await input(1024)) || {}
            if (action === 'dismiss') {
              player.dismiss()
              return json(player.status())
            }
            if (action === 'stop') return json(await player.stopAndTurnOff(runId, check))
            if (['pause', 'resume', 'skip'].includes(action))
              return json(await player.transport(action, runId, step, check))
            if (action === 'override') return json(player.override(overrideId, policy, check))
            if (action === 'resumeSchedule') return json(await player.resumeSchedule(overrideId, check))
            if (
              !['start', 'switch'].includes(action) ||
              targetId !== selected.targetId ||
              !Number.isInteger(count)
            )
              fail(400, 'Select a connected controller first.')
            const list = project.playlists?.find((s) => s.id === id)
            if (!list || revision !== project.revision || saving)
              fail(
                409,
                'Refresh to play the latest saved playlist.',
                saving ? 'STUDIO_BUSY' : !list ? 'PLAYLIST_NOT_FOUND' : 'STALE_REVISION',
              )
            return json(
              await player.start(
                list,
                count,
                check,
                false,
                action === 'switch' ? { runId, step } : undefined,
              ),
            )
          }
        }
        if (path === '/api/playlist' && post) {
          const { action, id } = (await input()) || {}
          if (player.automationStatus().id) fail(409, 'Stop the PixLlama playlist before resuming WLED.')
          return json(describe(await output.playlist(action, id, check)))
        }
        if (path === '/api/playing' && get) {
          if (device) trust.watch(device, res)
          return peek.subscribe(res)
        }
        if (path === '/api/apply' && req.method === 'POST') {
          const { look: design, count, live, sceneId, revision, quick } = (await input()) || {}
          if ((quick || sceneId) && revision !== project.revision)
            fail(409, 'Your favorites changed. Refresh and try again.')
          const look = sceneId ? project.scenes.find((s) => s.id === sceneId)?.look : design
          if (!validLook(look)) fail(400, 'Invalid effect settings.')
          if ((live || quick || sceneId) && player.status().id)
            fail(409, 'A playlist is playing. Use Apply to lights to take over.')
          return json(await player.takeOver(look, count, check, sceneId))
        }
        fail(404, 'Unknown request.')
      }
      if (vite) return vite.middlewares(req, res)
      if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Method not allowed.')
      const icon = /^\/apple-touch-icon(?:-180x180)?(?:-precomposed)?\.png$/.test(path)
      const file = resolve(
        dist,
        path === '/' ? 'index.html' : icon ? 'apple-touch-icon.png' : '.' + path,
      )
      const type = mime[extname(file)]
      if (!file.startsWith(dist + sep) || !type) fail(404, 'File not found.')
      const bytes = await readFile(file).catch(() =>
        fail(404, 'File not found. Run npm run build first.'),
      )
      // Home Screen icon fetches can outlive the tab. Cache only public artwork.
      if (icon || /^\/assets\/icons\/llama-(180|192|512)\.png$/.test(path))
        res.setHeader('Cache-Control', 'private, max-age=86400')
      res.writeHead(200, {
        'Content-Length': bytes.length,
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          file === resolve(dist, 'assets/wled/worker.js')
            ? "default-src 'none'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'; frame-ancestors 'none'"
            : "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      })
      res.end(bytes)
    } catch (e) {
      if (!e.status) console.error(e.message)
      json(
        {
          error: e.status ? e.message : 'Server error. Check that PixLlama is running.',
          code: e.apiCode,
        },
        e.status || 500,
      )
    } finally {
      if (write) writes--
    }
  })
  return server
}

if (import.meta.main) {
  const dev = process.argv.includes('--dev')
  const dataDir = process.env.STUDIO_DATA_DIR || studioDirectory()
  const tls = dev ? undefined : loadTransport()
  const ports = dev ? undefined : configuredPorts(dataDir)
  const port = ports?.https ?? Number(process.env.PORT || 4173)
  const server = await createStudio({
    dev,
    tls,
    controller: process.env.WLED_URL,
    dataDir,
    ports,
  })
  server.listen(port, dev ? '127.0.0.1' : '0.0.0.0', () => {
    console.log('PixLlama at ' + (dev ? 'http' : 'https') + '://localhost:' + server.address().port)
  })
}
