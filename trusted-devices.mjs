import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { resolve } from 'node:path'

const cookieName = '__Host-studio-device'
const credential = () => randomBytes(32).toString('base64url')
const hash = (value) => createHash('sha256').update(value).digest('hex')
const lifetime = { admin: 365 * 86400, family: 180 * 86400, guest: 12 * 3600 }
function cookie(res, token, seconds) {
  res.setHeader(
    'Set-Cookie',
    cookieName + '=' + token + '; Max-Age=' + seconds + '; Path=/; Secure; HttpOnly; SameSite=Strict',
  )
}
function reject(status, message) {
  throw Object.assign(new Error(message), { status })
}
const summary = ({ id, role, name, created, expires }) => ({ id, role, name, created, expires })

// Pairing is deliberately single-process. Consume invitations and commit the
// small device list synchronously so two simultaneous redemptions cannot win.
export function trustedDevices(dataDir, now = Date.now) {
  const file = resolve(dataDir, 'devices.json')
  let devices = []
  try {
    devices = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  if (
    !Array.isArray(devices) ||
    devices.some(
      (d) =>
        !['guest', 'family', 'admin'].includes(d.role) ||
        !Number.isFinite(d.expires) ||
        typeof d.digest !== 'string',
    )
  )
    throw new Error('Check the trusted device file.')
  const active = () => devices.filter((d) => d.expires > now())
  function commit(next) {
    writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 })
    renameSync(file + '.tmp', file)
    devices = next
  }
  let invite
  const streams = new Map()
  function identify(req) {
    const value = (req.headers.cookie || '')
      .split(';')
      .map((str) => str.trim())
      .find((s) => s.startsWith(cookieName + '='))
      ?.slice(cookieName.length + 1)
    if (!value || !/^[\w-]{43}$/.test(value)) return
    const digest = hash(value)
    return active().find((d) => d.digest === digest)
  }
  function revoke(id, owner = false) {
    if (!owner && devices.some((d) => d.id === id && d.role === 'admin'))
      reject(403, 'Remove an administrator from the server console.')
    const next = devices.filter((d) => d.id !== id)
    if (next.length === devices.length) reject(404, 'Device already removed.')
    commit(next)
    for (const [res, device] of streams) if (device.id === id) end(res)
  }
  function end(res) {
    streams.delete(res)
    res.end(
      JSON.stringify({ error: 'This browser is no longer paired.', retry: false, unpaired: true }) +
        '\n',
    )
  }
  function watch(device, res) {
    streams.set(res, device)
    const check = setInterval(() => {
      if (device.expires <= now()) end(res)
    }, 1000)
    check.unref()
    res.once('close', () => {
      clearInterval(check)
      streams.delete(res)
    })
  }
  function createInvite(role, urls, owner = false) {
    if (role === 'admin' && !owner) reject(403, 'Administrator pairing requires the server console.')
    if (!['guest', 'family', 'admin'].includes(role)) reject(400, 'Choose Family or Guest.')
    if (!urls.length) reject(409, 'Configure an HTTPS address for pairing first.')
    const key = credential()
    invite = { id: randomUUID(), role, expires: now() + 300000, digest: hash(key) }
    return { id: invite.id, expires: invite.expires, urls: urls.map((url) => url + '/#pair=' + key) }
  }
  function pair(data, res) {
    const { code, name } = data || {}
    if (
      !invite ||
      invite.expires <= now() ||
      typeof code !== 'string' ||
      code.length !== 43 ||
      hash(code) !== invite.digest
    )
      reject(403, 'This code has expired or was already used. Ask for a new pairing code.')
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > 48 ||
      /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name)
    )
      reject(400, 'Enter a device name of up to 48 characters.')
    const { role } = invite
    const token = credential()
    const next = active()
    if (next.length >= 100) reject(409, 'Device limit reached (100). Remove an old device first.')
    const device = {
      id: randomUUID(),
      name: name.trim(),
      role,
      created: now(),
      expires: now() + lifetime[role] * 1000,
      digest: hash(token),
    }
    commit([...next, device])
    invite = undefined
    cookie(res, token, lifetime[role])
    return summary(device)
  }
  return {
    identify,
    watch,
    createInvite,
    pair,
    revoke,
    summary,
    cancel(id) {
      if (invite?.id === id) invite = undefined
    },
    list() {
      return {
        devices: active().map(summary),
        pending: invite && invite.expires > now() ? invite.id : null,
      }
    },
    logout(device, res) {
      revoke(device.id, true)
      cookie(res, '', 0)
    },
    check(device) {
      if (!device || device.expires <= now() || !devices.includes(device))
        reject(401, 'Pair this browser to continue.')
    },
  }
}
