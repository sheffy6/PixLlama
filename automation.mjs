import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

const digest = (token) => createHash('sha256').update(token).digest()

// A single revocable credential, separate from all paired browser sessions.
// Only the create response contains the secret. The public id guards stale revocations.
export function automationAccess(dataDir) {
  const file = resolve(dataDir, 'automation-access.json')
  let key
  try {
    key = JSON.parse(readFileSync(file, 'utf8'))
    if (!key?.id || !Number.isFinite(key.created) || !/^[a-f0-9]{64}$/.test(key.digest))
      throw new Error('Check the automation access file.')
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  function summary() {
    return key ? { id: key.id, created: key.created } : { id: null }
  }
  function create() {
    if (key) fail(409, 'An automation token already exists. Reopen Automation to manage it.')
    const token = randomBytes(32).toString('base64url')
    const next = { id: randomUUID(), created: Date.now(), digest: digest(token).toString('hex') }
    writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 })
    renameSync(file + '.tmp', file)
    key = next
    return { ...summary(), token }
  }
  function revoke(id) {
    if (!key || key.id !== id) fail(409, 'Automation access changed. Reopen Automation.')
    unlinkSync(file)
    key = undefined
  }
  function authorize(header) {
    const token = /^Bearer ([\w-]{43})$/i.exec(header)?.[1]
    if (!key || !token || !timingSafeEqual(digest(token), Buffer.from(key.digest, 'hex')))
      fail(401, 'A valid automation token is required.')
    const authorized = key
    return () => {
      if (key !== authorized) fail(403, 'Automation access was revoked.')
    }
  }
  return { summary, create, revoke, authorize }
}

export function playback(player, lists = []) {
  const status = player.automationStatus()
  return {
    playing: status.id ? status : null,
    ...(status.overridden && { manual: player.status() }),
    error: status.error || null,
    playlists: lists.map(({ id, name }) => ({ id, name })),
  }
}

export async function control(player, lists = [], command, check) {
  const { action, id, name, runId } = command || {}
  const only = (field) => Object.keys(command).every((k) => k === 'action' || k === field)
  if (action === 'stop' && only('runId') && (runId === undefined || typeof runId === 'string')) {
    const active = player.automationStatus()
    if (active.id && !active.automated) fail(409, 'A manual playlist is playing. Stop it in PixLlama.')
    const { offConfirmed } = await player.stopAndTurnOff(runId, check, true)
    return { offConfirmed }
  }
  if (
    action !== 'start' ||
    !((only('id') && typeof id === 'string') || (only('name') && typeof name === 'string'))
  )
    fail(400, 'Use start with a saved playlist id or name, or stop with an optional runId.')
  const matches = lists.filter((list) => (id !== undefined ? list.id === id : list.name === name))
  if (!matches.length) fail(404, 'No matching saved playlist found.')
  if (matches.length > 1)
    fail(409, 'Multiple playlists share that name. Start it by playlist ID instead.')
  await player.start(matches[0], undefined, check, true)
}
