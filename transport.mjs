import { randomUUID, X509Certificate } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { hostname, networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { createServer as httpsServer } from 'node:https'
import { createServer as tcpServer, isIPv4 } from 'node:net'
import { fileURLToPath } from 'node:url'

export const privateIp = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)
// Use the same private directory for TLS setup and the server. Upgrades
// keep the original directory until the owner moves it to the new name.
export function studioDirectory(root = fileURLToPath(new URL('.', import.meta.url))) {
  const current = resolve(root, '.pixllama')
  const legacy = resolve(root, '.luma')
  return existsSync(current) || !existsSync(legacy) ? current : legacy
}
const directory = resolve(studioDirectory(), 'tls')
function localNames() {
  const name = hostname().toLowerCase()
  const ips = Object.values(networkInterfaces())
    .flat()
    .filter((i) => i?.family === 'IPv4' && !i.internal && privateIp(i.address))
    .map((i) => i.address)
  return [...new Set([...(/^[a-z0-9][a-z0-9-]*\.local$/.test(name) ? [name] : []), ...ips])]
}

// Run explicitly on the development computer. No trust store modifications, and
// only the public issuer certificate is copied into the project data folder.
function setup() {
  process.umask(0o077)
  const ca = execFileSync('mkcert', ['-CAROOT'], { encoding: 'utf8' }).trim()
  const issuer = new X509Certificate(readFileSync(resolve(ca, 'rootCA.pem')))
  const hosts = localNames()
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const cert = resolve(directory, 'cert.pem')
  const key = resolve(directory, 'key.pem')
  execFileSync(
    'mkcert',
    ['-cert-file', cert + '.new', '-key-file', key + '.new', 'localhost', '127.0.0.1', ...hosts],
    { stdio: 'inherit' },
  )
  const leaf = new X509Certificate(readFileSync(cert + '.new'))
  if (!issuer.ca || !leaf.verify(issuer.publicKey))
    throw new Error('Unexpected local certificate issuer.')
  renameSync(key + '.new', key)
  renameSync(cert + '.new', cert)
  writeFileSync(resolve(directory, 'Studio-CA.cer'), issuer.raw, { mode: 0o600 })
  console.log('Local HTTPS prepared. Public issuer SHA-256', issuer.fingerprint256)
}

export function loadTransport(env = process.env) {
  const { TLS_KEY, TLS_CERT, TLS_ISSUER, STUDIO_HOST, STUDIO_ALIASES } = env
  if (!!TLS_CERT !== !!TLS_KEY) throw new Error('Set both TLS_CERT and TLS_KEY.')
  const aliases = STUDIO_ALIASES ? STUDIO_ALIASES.split(',').map((h) => h.trim().toLowerCase()) : []
  for (const h of [...(STUDIO_HOST ? [STUDIO_HOST] : []), ...aliases]) {
    if (
      h.length > 253 ||
      !h.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) ||
      (/^[\d.]+$/.test(h) && !(isIPv4(h) && privateIp(h)))
    )
      throw new Error('Use a DNS name or private IPv4 address without a scheme or port.')
  }
  if (aliases.includes('localhost')) throw new Error('Use a network name for STUDIO_ALIASES.')
  const cert = readFileSync(TLS_CERT || resolve(directory, 'cert.pem'))
  const key = readFileSync(TLS_KEY || resolve(directory, 'key.pem'))
  const leaf = new X509Certificate(cert)
  if (Date.now() >= Date.parse(leaf.validTo) || Date.now() < Date.parse(leaf.validFrom))
    throw new Error('Renew the HTTPS certificate before starting.')
  const matches = (host) =>
    !!(privateIp(host) ? leaf.checkIP(host) : leaf.checkHost(host, { subject: 'never' }))
  if (!matches('localhost')) throw new Error('Include localhost in the certificate for owner access.')
  const hosts = STUDIO_HOST ? [STUDIO_HOST.toLowerCase()] : localNames().filter(matches)
  if (STUDIO_HOST && !matches(hosts[0]))
    throw new Error('STUDIO_HOST does not match the HTTPS certificate.')
  for (const alias of aliases) {
    if (!matches(alias)) throw new Error('STUDIO_ALIASES must match the HTTPS certificate.')
    if (!hosts.includes(alias)) hosts.push(alias)
  }
  if (STUDIO_HOST) {
    for (const ip of localNames().filter(privateIp)) {
      if (matches(ip) && !hosts.includes(ip)) hosts.push(ip)
    }
  }
  const issuerFile = TLS_ISSUER || (!TLS_CERT && resolve(directory, 'Studio-CA.cer'))
  const issuer = issuerFile ? new X509Certificate(readFileSync(issuerFile)) : null
  if (issuer && (!issuer.ca || !leaf.verify(issuer.publicKey)))
    throw new Error('Check the local HTTPS certificate issuer.')
  return { cert, key, hosts, issuer }
}

const validPort = (n, minimum) => Number.isInteger(n) && n >= minimum && n <= 65535
function validatePorts({ https, http, alias = 0 }, minimum) {
  if (
    !validPort(https, minimum) ||
    (http !== 0 && !validPort(http, minimum)) ||
    (alias !== 0 && !validPort(alias, minimum)) ||
    https === http ||
    (alias && (alias === https || alias === http))
  )
    throw Object.assign(
      new Error('Choose different ports from ' + minimum + ' to 65535. Use 0 to disable HTTP.'),
      { status: 400 },
    )
}
function storePorts(file, { https, http }) {
  const temp = file + '.' + randomUUID() + '.tmp'
  writeFileSync(temp, JSON.stringify({ https, http }), { flag: 'wx', mode: 0o600, flush: true })
  renameSync(temp, file)
}

// Resolve once in the launcher. Trials and rollbacks inherit the running ports
// until the owner restarts the service, even if a change has been staged.
export function configuredPorts(dataDir, env = process.env) {
  const file = resolve(dataDir, 'network.json')
  if (env.PORT || env.HTTP_REDIRECT_PORT || env.HTTPS_ALIAS_PORT || env.PIXLLAMA_CHILD === '1') {
    // A pre-0.1.2 launcher without PORT probes its child on 4174.
    const ports = {
      https: Number(env.PORT || (env.PIXLLAMA_CHILD === '1' ? 4174 : 8443)),
      http: Number(env.HTTP_REDIRECT_PORT || 0),
      alias: Number(env.HTTPS_ALIAS_PORT || 0),
      managed: env.PIXLLAMA_LOCAL_PORTS !== '1',
    }
    validatePorts(ports, 1)
    return ports
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  if (!existsSync(file)) {
    const existing = [
      'studio.json',
      'devices.json',
      'admin-login.json',
      'controller-settings.json',
      'updates',
    ].some((name) => existsSync(resolve(dataDir, name)))
    storePorts(file, existing ? { https: 4174, http: 0 } : { https: 8443, http: 8080 })
  }
  return { ...readPorts(file), alias: 0, managed: false }
}
function readPorts(file) {
  const { https, http } = JSON.parse(readFileSync(file, 'utf8'))
  validatePorts({ https, http }, 1024)
  return { https, http }
}
export function localPorts(dataDir, active) {
  const file = resolve(dataDir, 'network.json')
  return {
    pending() {
      if (active.managed || !existsSync(file)) return null
      const next = readPorts(file)
      return next.https === active.https && next.http === active.http ? null : next
    },
    async save(input, check) {
      const { https, http } = input || {}
      validatePorts({ https, http }, 1024)
      for (const port of [https, http]) {
        if (!port || port === active.https || port === active.http) continue
        // A wildcard bind alone can succeed on macOS even when a loopback
        // service would still receive the owner's connections.
        for (const address of ['127.0.0.1', '0.0.0.0'])
          await new Promise((resolve, reject) => {
            const test = tcpServer((socket) => socket.destroy())
            test.once('error', () =>
              reject(
                Object.assign(new Error('Port ' + port + ' is unavailable. Choose another port.'), {
                  status: 409,
                }),
              ),
            )
            test.listen(port, address, () => test.close(resolve))
          })
      }
      check()
      storePorts(file, { https, http })
    },
  }
}

const loopback = (address) => address === '127.0.0.1' || address === '::1'

// Build the destination from a certificate-checked name, never an arbitrary Host.
export function bookmarkTarget(hosts, host, { remoteAddress, localPort }, httpsPort = localPort) {
  const local = loopback(remoteAddress)
  if (!local && !privateIp(remoteAddress)) return
  const matches = (name) => host === name + ':' + localPort || (localPort === 80 && host === name)
  let name = hosts.find((h) => h !== 'localhost' && matches(h))
  // Preserve loopback bookmarks from before localhost became the owner origin.
  if (!name && local && (matches('localhost') || matches('127.0.0.1'))) name = 'localhost'
  // Clear fragments so an HTTP link cannot supply a pairing code.
  if (name) return 'https://' + name + (httpsPort === 443 ? '' : ':' + httpsPort) + '/#'
}

export function redirectServer(hosts, httpsPort) {
  function redirect(req, res) {
    const page = req.url.split('?', 1)[0]
    const navigation =
      (req.method === 'GET' || req.method === 'HEAD') &&
      (page === '/' || page === '/index.html') &&
      req.headersDistinct.host?.length === 1 &&
      !['authorization', 'expect', 'upgrade', 'transfer-encoding'].some((h) => h in req.headers) &&
      !Number(req.headers['content-length'])
    const location =
      navigation && bookmarkTarget(hosts, req.headers.host.toLowerCase(), req.socket, httpsPort)
    res.writeHead(location ? 302 : 404, {
      Connection: 'close',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      ...(location && { Location: location }),
    })
    res.end()
  }
  const server = createServer(redirect)
  // Do not solicit an HTTP request body with 100 Continue.
  server.on('checkContinue', redirect)
  return server
}

// The HTTPS port also receives plain HTTP when a browser guesses the scheme.
// Give each connection to exactly one parser. Only HTTPS reaches the studio.
export function studioListener({ cert, key, hosts }) {
  const secure = httpsServer({ cert, key, minVersion: 'TLSv1.2' })
  const plain = redirectServer(hosts)
  const sockets = new Set()
  const server = tcpServer((socket) => {
    sockets.add(socket)
    socket.once('close', () => sockets.delete(socket))
    const drop = () => socket.destroy()
    socket.once('error', drop)
    socket.setTimeout(10000, drop)
    socket.once('data', (chunk) => {
      socket.pause()
      socket.unshift(chunk)
      socket.off('error', drop)
      if (chunk[0] === 0x16) {
        // A TLS client starts with a handshake record.
        socket.setTimeout(0)
        socket.off('timeout', drop)
        secure.emit('connection', socket)
      } else {
        plain.emit('connection', socket)
        socket.resume()
      }
    })
  })
  secure.on('request', (req, res) => server.emit('request', req, res))
  // Both parsers share the TCP listener. Keep Node's connection tracking
  // and request/header timeouts active for injected sockets.
  for (const parser of [secure, plain]) {
    server.on('listening', () => parser.emit('listening'))
    server.on('close', () => parser.close())
  }
  server.closeAllConnections = () => {
    for (const socket of sockets) socket.destroy()
  }
  return server
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) setup()
