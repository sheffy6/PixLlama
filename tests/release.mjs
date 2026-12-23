import { execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { workers } from '../updates/worker.mjs'
import { materialize, packageName, unpack } from '../updates/releases.mjs'
import assert from 'node:assert/strict'

// Exercise the exact bytes intended for signing, away from the checkout and its node_modules.
const dir = await mkdtemp(join(tmpdir(), 'pixllama-release-'))
let worker
try {
  const image = unpack(
    await readFile(packageName),
    {
      tag: await readFile('release-tag.txt', 'utf8'),
      seq: Number(process.env.GITHUB_RUN_NUMBER),
    },
    process.env.GITHUB_SHA,
  )
  const dest = join(dir, 'app'),
    alias = join(dir, 'current')
  await materialize(image, dest)
  const manifest = JSON.parse(await readFile(join(dest, 'dist/assets/pixllama.webmanifest'), 'utf8'))
  for (const { src } of manifest.icons) {
    const original = await readFile(join('public/assets', src))
    assert.ok(original.equals(await readFile(join(dest, 'dist/assets', src))), src)
  }
  // Keep the matching source and notices available even on offline installs.
  for (const name of await readdir('public/assets/wled')) {
    const original = await readFile(join('public/assets/wled', name))
    assert.ok(original.equals(await readFile(join(dest, 'dist/assets/wled', name))), name)
  }
  await symlink(dest, alias, 'dir')
  const cert = join(dir, 'cert.pem'),
    key = join(dir, 'key.pem')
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
      'subjectAltName=DNS:localhost',
      '-out',
      cert,
      '-keyout',
      key,
    ],
    { stdio: 'pipe' },
  )
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise((resolve) => probe.close(resolve))
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    TLS_CERT: cert,
    TLS_KEY: key,
    TLS_ISSUER: cert,
    STUDIO_HOST: 'localhost',
    WLED_URL: '',
    PORT: String(port),
  }
  worker = workers({
    dataDir: dir,
    ca: await readFile(cert),
    env,
    lost: () => assert.fail('Unexpected exit'),
  })
  await worker.start(alias, true)
  await worker.stop()
  await writeFile(join(dest, 'dist/index.html'), 'damaged')
  await assert.rejects(worker.start(alias, true), /Missing client/)
  console.log('Packaged HTTPS app started through a symlink and rejected a broken frontend.')
} finally {
  await worker?.stop()
  await rm(dir, { recursive: true, force: true })
}
