import { X509Certificate } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { hostname, networkInterfaces } from 'node:os'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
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

export function loadTransport() {
  const { TLS_KEY, TLS_CERT, TLS_ISSUER, STUDIO_HOST } = process.env
  if (!!TLS_CERT !== !!TLS_KEY) throw new Error('Set both TLS_CERT and TLS_KEY.')
  if (STUDIO_HOST && !/^[a-z0-9][a-z0-9.-]+$/i.test(STUDIO_HOST))
    throw new Error('STUDIO_HOST must be a DNS name without scheme or port.')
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

// Existing bookmarks have a loopback-only redirect. Never serve data or
// accept a command over HTTP, even if the old page is still running.
export function oldBookmark(port) {
  return createServer((req, res) => {
    const ok =
      req.method === 'GET' &&
      req.url === '/' &&
      ['localhost:4173', '127.0.0.1:4173'].includes(req.headers.host)
    res.writeHead(ok ? 302 : 404, {
      'Cache-Control': 'no-store',
      ...(ok && { Location: 'https://localhost:' + port + '/#' }),
    })
    res.end()
  })
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) setup()
