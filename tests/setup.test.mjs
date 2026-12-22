import assert from 'node:assert/strict'
import { test } from 'node:test'
import { localTarget, configuration } from '../setup.mjs'
import { fixture } from './fixture.mjs'
test('controller selection only accepts a private address and pins name resolution', async () => {
  for (const invalid of [
    'localhost',
    '127.0.0.1',
    '[::1]',
    '0x7f000001',
    'host.test',
    '169.254.1.1',
    'file:///tmp',
    'https://example.org',
    'wled.local:4174',
    'name@wled.local',
    'wled.local/path',
    '1.1.1.1',
    'wled.local?test',
    'wled.local#',
  ])
    await assert.rejects(localTarget(invalid))
  await assert.rejects(localTarget('demo.local', async () => ({ address: '127.0.0.1' })))
  assert.equal(
    await localTarget('http://DEMO.local:80/', async () => ({ address: '10.0.0.9' })),
    'http://10.0.0.9',
  )
})
test('preview-only choice persists, existing projects skip setup and stale clients cannot send an edit to a different strip', async (t) => {
  const f = await fixture({ setup: true })
  t.after(() => f.close())
  const request = (path, data) =>
    fetch(f.url + '/api/' + path, {
      headers: { 'X-PixLlama': 'studio', 'Content-Type': 'application/json' },
      method: data ? 'POST' : 'GET',
      body: JSON.stringify(data),
    })
  assert.equal((await (await request('settings')).json()).needsSetup, true)
  assert.equal((await configuration(f.dataDir, undefined, true)).summary().needsSetup, false)
  await request('settings', { action: 'finish' })
  assert.equal((await configuration(f.dataDir, undefined, false)).summary().needsSetup, false)
  await request('settings', { action: 'connect', address: 'demo.local' })
  const { targetId } = await (await request('controller')).json()
  assert.ok(targetId)
  assert.equal((await configuration(f.dataDir, undefined, false)).initial, f.controller)
  await request('settings', { action: 'disconnect' })
  assert.equal((await configuration(f.dataDir, f.controller, false)).initial, '')
  assert.equal((await request('power', { on: true, targetId })).status, 409)
  assert.equal(f.writes.length, 0)
})
