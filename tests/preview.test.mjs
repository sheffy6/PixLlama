import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { createStudio } from '../server.mjs'
import { fixture } from './fixture.mjs'
import { studioDirectory } from '../transport.mjs'

test('new installs use the PixLlama directory and existing installs keep their data and TLS path', async (t) => {
  const root = await mkdtemp(resolve(tmpdir(), 'pixllama-paths-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const current = resolve(root, '.pixllama')
  const legacy = resolve(root, '.luma')
  assert.equal(studioDirectory(root), current)
  await mkdir(legacy)
  assert.equal(studioDirectory(root), legacy)
  await mkdir(current)
  assert.equal(studioDirectory(root), current)
})

async function start(t, dataDir, controller) {
  const studio = await createStudio({ dataDir, controller })
  t.after(() => studio.close())
  studio.listen(0, '127.0.0.1')
  await once(studio, 'listening')
  return (endpoint) =>
    fetch('http://127.0.0.1:' + studio.address().port + '/api/' + endpoint, {
      headers: { 'X-PixLlama': 'studio' },
    })
}

test('a fresh install has no controller, saved layout or scenes', async (t) => {
  const dir = await mkdtemp(resolve(tmpdir(), 'pixllama-preview-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const get = await start(t, dir)
  assert.deepEqual(await (await get('studio')).json(), { revision: 0, layout: null, scenes: [] })
  const status = await get('controller')
  assert.equal(status.status, 503)
  assert.match((await status.json()).error, /WLED_URL/)
})

test('the private controller URL is optional and an explicit setting takes precedence', async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  await writeFile(resolve(f.dataDir, 'controller-url'), f.controller + '/\n')
  const configured = await start(t, f.dataDir)
  assert.equal((await (await configured('controller')).json()).host, new URL(f.controller).host)
  const preview = await start(t, f.dataDir, '')
  assert.equal((await preview('controller')).status, 503)
  assert.equal(f.reads.length, 1)
  assert.equal(f.writes.length, 0)
})
