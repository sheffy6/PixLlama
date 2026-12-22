import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

export const repo = 'sheffy6/PixLlama'
export const packageName = 'pixllama.json.gz'
export const proofName = 'pixllama.sigstore.json'
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const api = 'https://api.github.com/repos/' + repo
const number = '(0|[1-9][0-9]{0,7})'
const format = new RegExp(
  '^v' + [number, number, number].join('\\.') + '(?:-unstable\\.([1-9][0-9]{0,9}))?$',
)
export const parseTag = (tag) => typeof tag === 'string' && tag.match(format)?.slice(1).map(Number)
const validHash = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)
export function demand(ok, reason) {
  if (!ok) throw new Error(reason)
}

export function offer(releases, installed, unstable, floor = 0) {
  const now = parseTag(installed.tag)
  const sequence = (r) =>
    Number(r?.name?.match(/^PixLlama v\d+\.\d+\.\d+ · build ([1-9]\d{0,9})$/)?.[1]) || 0
  // A fresh checkout knows its stable version but not the Actions run number.
  // Don't offer the preview that preceded that version as an upgrade.
  const baseline = sequence(
    releases.find((r) => !r.draft && !r.prerelease && r.tag_name === installed.tag),
  )
  const choices = []
  for (const r of releases) {
    const parts = parseTag(r.tag_name)
    if (!parts || r.draft || r.prerelease !== !!parts[3] || (!unstable && r.prerelease)) continue
    const order = parts[0] - now[0] || parts[1] - now[1] || parts[2] - now[2]
    if (order < 0 || (!order && !r.prerelease && !now[3])) continue
    const seq = parts[3] || sequence(r)
    if (!seq || seq <= Math.max(installed.seq, floor, baseline)) continue
    const asset = r.assets?.find((a) => a.name === packageName)
    const hash = asset?.digest?.replace(/^sha256:/, '')
    if (!validHash(hash) || !r.assets.some((a) => a.name === proofName)) continue
    choices.push({ tag: r.tag_name, seq, hash, notes: String(r.body || '').slice(0, 2400) })
  }
  return choices.sort((a, b) => b.seq - a.seq)[0] ?? null
}

// All requests go to fixed public endpoints. Never follow a URL supplied by a manifest.
async function bytes(url, max, options = {}) {
  const signal = AbortSignal.timeout(30000)
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, { ...options, signal, redirect: 'manual' })
    if ([301, 302, 303, 307, 308].includes(res.status) && !options.method) {
      await res.body?.cancel()
      const next = new URL(res.headers.get('location'), url)
      demand(
        [
          'https://github.com',
          'https://release-assets.githubusercontent.com',
          'https://objects.githubusercontent.com',
        ].includes(next.origin) &&
          !next.username &&
          !next.password,
        'Unexpected download location.',
      )
      url = next.href
      continue
    }
    demand(res.ok && res.body, 'Update service unavailable (' + res.status + ').')
    let size = 0
    const chunks = []
    for await (const chunk of res.body) {
      size += chunk.length
      demand(size <= max, 'Update response too large.')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
  throw new Error('Too many redirects.')
}
async function json(url, options) {
  return JSON.parse(await bytes(url, 5_000_000, options))
}
export async function discover(current, unstable, floor) {
  const list = await json(api + '/releases?per_page=30')
  if (!list.some((r) => !r.prerelease && !r.draft) && list.length >= 30)
    list.push(await json(api + '/releases/latest'))
  return offer(list, current, unstable, floor)
}

export function checkRuntime(index, version = process.version) {
  const releases = index.filter((r) => /^v26\.\d+\.\d+$/.test(r.version))
  const i = releases.findIndex((r) => r.version === version)
  demand(
    i >= 0 && releases.slice(0, i).every((r) => r.security === false),
    'Install a supported, security-patched Node 26 runtime first.',
  )
}
export async function runtimeAudit() {
  checkRuntime(await json('https://nodejs.org/dist/index.json'))
}
export async function audit(deps) {
  demand(deps && Object.keys(deps).length > 0 && deps.ws && deps.react, 'Missing dependency inventory.')
  await runtimeAudit()
  const result = await json('https://registry.npmjs.org/-/npm/v1/security/advisories/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(deps),
  })
  demand(
    result && !Array.isArray(result) && typeof result === 'object' && !Object.keys(result).length,
    'Dependency advisory or invalid audit response. Installation blocked.',
  )
}

export async function verify(file, bundle, sha) {
  demand(/^[a-f0-9]{40}$/.test(sha), 'Unexpected source commit.')
  const { stdout } = await promisify(execFile)(
    'gh',
    [
      'attestation',
      'verify',
      file,
      '--bundle',
      bundle,
      '--repo',
      repo,
      '--cert-identity',
      'https://github.com/' + repo + '/.github/workflows/ci.yml@refs/heads/main',
      '--source-ref',
      'refs/heads/main',
      '--source-digest',
      sha,
      '--deny-self-hosted-runners',
      '--format',
      'json',
      '--jq',
      '.[].verificationResult.signature.certificate.sourceRepositoryIdentifier',
    ],
    {
      timeout: 45000,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        GH_HOST: 'github.com',
        GH_NO_UPDATE_NOTIFIER: '1',
        GH_PROMPT_DISABLED: '1',
      },
    },
  )
  demand(stdout.trim() === '1506524088', 'Unexpected signing repository.')
}

export const modules = [
  'ws',
  'bonjour-service',
  'multicast-dns',
  'dns-packet',
  'thunky',
  '@leichtgewicht/ip-codec',
  'fast-deep-equal',
]
export const appFiles = [
  'server.mjs',
  'controller.mjs',
  'automation.mjs',
  'now-playing.mjs',
  'playlists.mjs',
  'setup.mjs',
  'shows.mjs',
  'transport.mjs',
  'trusted-devices.mjs',
  'src/catalog.mjs',
  'src/pattern.mjs',
  'package.json',
  'LICENSE',
  'updates/ipc.mjs',
  'updates/manager.mjs',
  'updates/releases.mjs',
  'updates/worker.mjs',
]
export function unpack(raw, target, sha) {
  const image = JSON.parse(gunzipSync(raw, { maxOutputLength: 36_000_000 }))
  demand(
    image.schema === 1 &&
      image.tag === target.tag &&
      image.seq === target.seq &&
      image.sha === sha &&
      parseTag(image.tag),
    'This package does not match the requested release.',
  )
  const paths = Object.keys(image.files)
  demand(
    paths.length < 2500 &&
      [
        ...appFiles,
        'dist/index.html',
        ...modules.map((m) => 'node_modules/' + m + '/package.json'),
      ].every((p) => paths.includes(p)),
    'Incomplete package.',
  )
  for (const name of paths) {
    demand(
      (appFiles.includes(name) ||
        name.startsWith('dist/') ||
        modules.some((m) => name.startsWith('node_modules/' + m + '/'))) &&
        name.split('/').every((p) => /^[a-zA-Z0-9@_+.-]+$/.test(p) && p !== '.' && p !== '..') &&
        typeof image.files[name] === 'string',
      'Invalid package path or data.',
    )
  }
  return image
}
export async function materialize(image, path) {
  for (const [name, encoded] of Object.entries(image.files)) {
    const dest = join(path, name)
    await mkdir(join(dest, '..'), { recursive: true, mode: 0o700 })
    await writeFile(dest, Buffer.from(encoded, 'base64'), { flag: 'wx', mode: 0o600 })
  }
}

export async function prepare(root, target) {
  demand(parseTag(target.tag) && validHash(target.hash), 'Invalid update.')
  const dir = await mkdtemp(join(root, 'build-'))
  let reason = 'Could not download the release. Check your connection.'
  try {
    const base = 'https://github.com/' + repo + '/releases/download/' + target.tag + '/'
    const sha = (await json(api + '/git/ref/tags/' + target.tag)).object.sha
    const raw = await bytes(base + packageName, 20_000_000)
    const bundle = await bytes(base + proofName, 1_000_000)
    reason = 'Release verification failed. Check the signature, checksum and GitHub CLI installation.'
    demand(digest(raw) === target.hash, reason)
    const path = join(dir, packageName)
    await writeFile(path, raw, { mode: 0o600 })
    await writeFile(join(dir, proofName), bundle, { mode: 0o600 })
    await verify(path, join(dir, proofName), sha)
    const image = unpack(raw, target, sha)
    reason = 'Installation blocked. Check Node security updates, npm advisories and network access.'
    await audit(image.dependencies)
    reason = 'Could not stage this release. Check available storage.'
    await materialize(image, dir)
    return dir
  } catch {
    await rm(dir, { recursive: true, force: true })
    throw new Error(reason)
  }
}
