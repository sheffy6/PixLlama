import { argon2, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'

const cookieName = '__Host-studio-device'
const credential = () => randomBytes(32).toString('base64url')
const hash = (value) => createHash('sha256').update(value).digest('hex')
const lifetime = { admin: 365 * 86400, family: 180 * 86400, guest: 12 * 3600 }
const derive = promisify(argon2)
function verifier(password, salt) {
  return derive('argon2id', {
    message: password,
    nonce: Buffer.from(salt, 'base64url'),
    tagLength: 32,
    memory: 65536,
    passes: 3,
    parallelism: 1,
  })
}
function cookie(res, token, seconds) {
  res.setHeader(
    'Set-Cookie',
    cookieName +
      '=' +
      token +
      (seconds === undefined ? '' : '; Max-Age=' + seconds) +
      '; Path=/; Secure; HttpOnly; SameSite=Strict',
  )
}
function reject(status, message) {
  throw Object.assign(new Error(message), { status })
}
const summary = ({ id, role, name, created, expires, login }) => ({
  id,
  role,
  name,
  created,
  expires,
  ...(login && { login: true }),
})
function deviceName(name) {
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 48 ||
    /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name)
  )
    reject(400, 'Enter a device name of up to 48 characters.')
  return name.trim()
}

// Pairing is deliberately single-process. Consume invitations and commit the
// small device list synchronously so two simultaneous redemptions cannot win.
export function trustedDevices(dataDir, now = Date.now) {
  const file = resolve(dataDir, 'devices.json')
  const loginFile = resolve(dataDir, 'admin-login.json')
  let account
  try {
    const saved = JSON.parse(readFileSync(loginFile, 'utf8'))
    if (
      saved?.version !== 1 ||
      !/^[\w-]{22}$/.test(saved.salt) ||
      !/^[\w-]{43}$/.test(saved.verifier) ||
      !Array.isArray(saved.sessions) ||
      saved.sessions.some(
        (d) =>
          !d.login || d.role !== 'admin' || !Number.isFinite(d.expires) || typeof d.digest !== 'string',
      )
    )
      throw new Error('Check the admin login file.')
    account = saved
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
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
  const sessions = () => (account?.sessions || []).filter((d) => d.expires > now())
  // Keep the password verifier and its sessions together. A password change invalidates
  // all password sessions atomically without changing any pre-existing QR pairings.
  function saveLogin(next) {
    if (next) {
      writeFileSync(loginFile + '.tmp', JSON.stringify(next), { mode: 0o600, flush: true })
      renameSync(loginFile + '.tmp', loginFile)
    } else unlinkSync(loginFile)
    account = next
    for (const [res, d] of streams) if (d.login && !next?.sessions.includes(d)) end(res)
  }
  let hashing = false
  let failures = []
  async function exclusive(operation) {
    if (hashing) reject(429, 'Another sign-in is in progress. Try again in a moment.')
    hashing = true
    try {
      return await operation()
    } finally {
      hashing = false
    }
  }
  async function authenticate(password) {
    failures = failures.filter((t) => now() - t < 60000)
    if (failures.length >= 5) reject(429, 'Too many attempts. Wait a minute and try again.')
    if (
      !account ||
      typeof password !== 'string' ||
      !password ||
      password.length > 256 ||
      !timingSafeEqual(
        await verifier(password, account.salt),
        Buffer.from(account.verifier, 'base64url'),
      )
    ) {
      failures.push(now())
      reject(403, 'Incorrect admin password.')
    }
    failures = []
  }
  function password(data, check) {
    return exclusive(async () => {
      if (data?.action !== (account ? 'change' : 'setup'))
        reject(409, 'Admin sign-in changed. Reopen Settings.')
      const next = data.password
      if (
        typeof next !== 'string' ||
        [...next].length < 15 ||
        [...next].length > 128 ||
        !next.trim() ||
        !next.isWellFormed()
      )
        reject(400, 'Use 15 to 128 characters for the new password.')
      if (account) await authenticate(data.current)
      const salt = randomBytes(16).toString('base64url')
      const value = await verifier(next, salt)
      check()
      saveLogin({ version: 1, salt, verifier: value.toString('base64url'), sessions: [] })
      failures = []
      return { configured: true }
    })
  }
  function signIn(data, res) {
    return exclusive(async () => {
      if (!account) reject(403, 'Set up admin sign-in on a trusted administrator device first.')
      if (typeof data?.remember !== 'boolean') reject(400, 'Choose whether to remember this browser.')
      const name = deviceName(data.name)
      await authenticate(data.password)
      if (res.destroyed) reject(409, 'Sign-in interrupted.')
      const token = credential()
      const seconds = data.remember ? 30 * 86400 : 12 * 3600
      const session = {
        id: randomUUID(),
        role: 'admin',
        name,
        login: true,
        created: now(),
        expires: now() + seconds * 1000,
        digest: hash(token),
      }
      // Bound storage without making a lost browser a permanent lockout.
      saveLogin({ ...account, sessions: [...sessions().slice(-24), session] })
      cookie(res, token, data.remember ? seconds : undefined)
      return summary(session)
    })
  }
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
    return [...active(), ...sessions()].find((d) => d.digest === digest)
  }
  function revoke(id, owner = false) {
    if (account?.sessions.some((d) => d.id === id)) {
      saveLogin({ ...account, sessions: sessions().filter((d) => d.id !== id) })
      return
    }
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
    const label = deviceName(name)
    const { role } = invite
    const token = credential()
    const next = active()
    if (next.length >= 100) reject(409, 'Device limit reached (100). Remove an old device first.')
    const device = {
      id: randomUUID(),
      name: label,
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
    configured: () => !!account,
    resetPassword() {
      return exclusive(() => {
        if (account) saveLogin(undefined)
        failures = []
        return { configured: false }
      })
    },
    signIn,
    password,
    revoke,
    summary,
    cancel(id) {
      if (invite?.id === id) invite = undefined
    },
    list() {
      return {
        devices: [...active(), ...sessions()].map(summary),
        pending: invite && invite.expires > now() ? invite.id : null,
      }
    },
    logout(device, res) {
      revoke(device.id, true)
      cookie(res, '', 0)
    },
    check(device) {
      if (
        !device ||
        device.expires <= now() ||
        !(device.login ? account?.sessions : devices)?.includes(device)
      )
        reject(401, 'Pair this browser to continue.')
    },
  }
}
