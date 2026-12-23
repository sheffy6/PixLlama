import { request } from 'node:https'
import { createStudio } from '../server.mjs'
import http from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { WebSocketServer } from 'ws'
import { effects, palettes } from '../src/catalog.mjs'
export function data() {
  const effectsById = [],
    palettesById = []
  for (const effect of effects) effectsById[effect.id] = effect.name
  effectsById[84] = 'Solid Pattern Tri'
  for (const pal of palettes) palettesById[pal.id] = pal.name
  return {
    info: { ver: 'demo', leds: { count: 300 } },
    state: {
      on: true,
      bri: 160,
      seg: [{ id: 0, on: true, frz: false, fx: 0, start: 0, stop: 300, grp: 1, spc: 0 }],
    },
    effects: effectsById,
    palettes: palettesById,
  }
}
async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return 'http://127.0.0.1:' + server.address().port
}
export async function fixture({
  beforeReadReply,
  beforeWriteReply,
  ignoresOff = false,
  secure = false,
  playlist = false,
  ignoresFx = false,
  setup = false,
  updates,
} = {}) {
  const writes = []
  const reads = []
  const device = data()
  const metadata = device.effects.map(() => '')
  const presets = {
    42: { n: 'Demo loop', playlist: { ps: [10, 11, 12], dur: [100, 150], repeat: 0 } },
    10: { n: 'Ocean', bri: 153, seg: [{ fx: 0, col: [[10, 69, 255]] }] },
    11: { n: 'Sunset', bri: 204, seg: [{ fx: 80, pal: 13, sx: 150, ix: 128 }] },
    12: { n: 'Ember', bri: 204, seg: [{ fx: 102, col: [[240, 112, 10]] }] },
  }
  if (playlist) {
    device.info.mac = 'private-test-mac'
    Object.assign(device.state, { pl: 42, ps: 10 })
    device.state.seg[0].bri = 255
  }
  const swatches = {
    199: [
      [0, 17, 34, 51],
      [255, 68, 85, 102],
    ],
  }
  const lamps = Array(300).fill(null)
  const fake = http.createServer(async (req, res) => {
    if (req.url === '/settings/s.js?p=2')
      return res.end('d.Sf.GV.value="2.8";d.Sf.OTHER.value="private-setting";')
    if (req.url === '/json/fxdata') return res.end(JSON.stringify(metadata))
    if (req.url === '/json/palx?page=0') return res.end(JSON.stringify({ m: 1, p: {} }))
    if (req.url === '/json/palx?page=1') return res.end(JSON.stringify({ m: 1, p: swatches }))
    if (req.url === '/presets.json') return res.end(JSON.stringify(presets))
    if (req.url === '/json' && req.method === 'GET') {
      reads.push(req.url)
      const snapshot = JSON.stringify(device)
      if (beforeReadReply) await beforeReadReply(reads.length)
      return res.end(snapshot)
    }
    if (req.url === '/json/state' && req.method === 'POST') {
      let raw = ''
      for await (const chunk of req) raw += chunk
      const d = JSON.parse(raw)
      writes.push(d)
      const s = d.seg?.[0]
      if (playlist && Number.isInteger(s?.fx) && !ignoresFx) device.state.pl = -1
      if (playlist && presets[d.ps]?.playlist) {
        setTimeout(() => {
          device.state.pl = d.ps
          device.state.ps = presets[d.ps].playlist.ps[0]
        }, 50)
      }
      if (s?.i) {
        if (!device.state.on || !device.state.seg[0].on || s.i.length > 257) {
          res.writeHead(400)
          return res.end()
        }
        const [offset, ...colors] = s.i
        if (!device.state.seg[0].frz) lamps.fill(null)
        lamps.splice(offset, colors.length, ...colors)
        device.state.seg[0].frz = true
      } else {
        if (d.on && !device.state.on)
          device.state.seg.forEach((item) => {
            item.frz = false
          })
        device.state = {
          ...device.state,
          on: ignoresOff && d.on === false ? device.state.on : (d.on ?? device.state.on),
          bri: d.bri ?? device.state.bri,
          seg: d.seg ? [{ ...device.state.seg[0], ...s }] : device.state.seg,
        }
      }
      if (beforeWriteReply) await beforeWriteReply(writes.length)
      return res.end(JSON.stringify(device.state))
    }
    res.writeHead(404)
    res.end()
  })
  const dataDir = await mkdtemp(resolve(tmpdir(), 'pixllama-test-'))
  const sockets = new WebSocketServer({ server: fake, path: '/ws' })
  const peek = {
    colors: Buffer.alloc(300 * 3),
    subscriptions: [],
    clients: sockets.clients,
    notify() {
      for (const client of sockets.clients)
        client.send(JSON.stringify({ state: device.state, info: device.info }))
    },
  }
  sockets.on('connection', (client) => {
    let timer
    client.send(JSON.stringify({ state: device.state, info: device.info }))
    client.on('message', (payload) => {
      const msg = JSON.parse(payload)
      peek.subscriptions.push(msg)
      if (msg.lv)
        timer = setInterval(() => {
          if (peek.colors) client.send(Buffer.concat([Buffer.from([76, 1]), peek.colors]))
        }, 50)
    })
    client.on('close', () => clearInterval(timer))
  })
  const controller = await listen(fake)
  let tls
  if (secure) {
    // Independent short-lived test identity. No system trust or real studio data.
    const key = resolve(dataDir, 'test.key')
    const cert = resolve(dataDir, 'test.crt')
    execFileSync(
      'openssl',
      [
        'req',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-x509',
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost,IP:127.0.0.1',
        '-out',
        cert,
        '-keyout',
        key,
      ],
      { stdio: 'pipe' },
    )
    tls = {
      key: await readFile(key),
      cert: await readFile(cert),
      hosts: ['127.0.0.1'],
      issuer: new X509Certificate(await readFile(cert)),
    }
  }
  const network = {
    discover: async () => [{ name: 'Demo strip', address: 'demo.local' }],
    async probe(address) {
      if (![new URL(controller).host, 'demo.local'].includes(address))
        throw Object.assign(new Error('No WLED response.'), { status: 502 })
      const { details } = await import('../setup.mjs')
      return { url: controller, info: details(device) }
    },
  }
  const studio = await createStudio({
    dataDir,
    controller: setup ? undefined : controller,
    tls,
    network,
    updates,
  })
  const base = await listen(studio)
  const url = secure ? base.replace('http://127.0.0.1', 'https://localhost') : base
  return {
    url,
    dataDir,
    ca: tls?.cert,
    writes,
    reads,
    lamps,
    metadata,
    swatches,
    device,
    presets,
    controller,
    peek,
    async close() {
      for (const socket of sockets.clients) socket.terminate()
      sockets.close()
      studio.close()
      studio.closeAllConnections()
      fake.close()
      await rm(dataDir, { recursive: true, force: true })
    },
  }
}

export function call(f, host, path, { data, cookie, headers, studio = true } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: host,
        ...(headers?.Host && { servername: 'localhost' }),
        port: new URL(f.url).port,
        family: 4,
        ca: f.ca,
        agent: false,
        path: '/api/' + path,
        method: data ? 'POST' : 'GET',
        timeout: 5000,
        headers: {
          ...(studio && { 'X-PixLlama': 'studio' }),
          'Content-Type': 'application/json',
          ...(cookie && { Cookie: cookie }),
          ...headers,
        },
      },
      (res) => {
        if (path === 'playing' && res.statusCode === 200) return resolve(res)
        const parts = []
        res.on('data', (chunk) => parts.push(chunk))
        res.on('end', () => {
          const bytes = Buffer.concat(parts)
          const cookie = res.headers['set-cookie']?.[0]
          const body = res.headers['content-type'] === 'application/json' ? JSON.parse(bytes) : bytes
          resolve({ status: res.statusCode, body, cookie })
        })
      },
    )
    req.on('error', reject)
    req.on('timeout', () => req.destroy(new Error('Request timeout')))
    req.end(JSON.stringify(data))
  })
}
