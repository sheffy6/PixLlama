import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './fixture.mjs'
import { setTimeout as delay } from 'node:timers/promises'

const headers = { 'X-PixLlama': 'studio' }
async function watch(f) {
  const res = await fetch(f.url + '/api/playing', { headers, signal: AbortSignal.timeout(6000) })
  assert.equal(res.status, 200)
  const reader = res.body.getReader()
  let pending = ''
  return {
    async frame() {
      while (!pending.includes('\n')) {
        const chunk = await reader.read()
        assert.equal(chunk.done, false)
        pending += Buffer.from(chunk.value).toString()
      }
      const i = pending.indexOf('\n')
      const value = JSON.parse(pending.slice(0, i))
      pending = pending.slice(i + 1)
      return value
    },
    close: () => reader.cancel(),
  }
}

test('paired viewers share one read-only Peek subscription until the last viewer leaves', async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  assert.equal((await fetch(f.url + '/api/playing')).status, 403)
  assert.equal(
    (await fetch(f.url + '/api/playing', { headers: { ...headers, Origin: 'https://example.com' } }))
      .status,
    403,
  )
  assert.equal((await fetch(f.url + '/api/playing', { headers, method: 'POST' })).status, 404)
  assert.equal(f.peek.clients.size, 0)
  f.device.info.mac = 'test-private-value'
  f.peek.colors.set([1, 6, 255], 0)
  f.peek.colors.set([245, 124, 51], 299 * 3)
  const a = await watch(f)
  const b = await watch(f)
  const first = await a.frame()
  const second = await b.frame()
  assert.equal(first.count, 300)
  assert.equal(first.brightness, 160)
  assert.ok(!JSON.stringify(first).includes('test-private-value'))
  assert.deepEqual(Buffer.from(first.rgb, 'base64'), f.peek.colors)
  assert.deepEqual(first, second)
  assert.deepEqual(f.peek.subscriptions, [{ lv: true }])
  await a.close()
  f.peek.colors.fill(79)
  const next = await b.frame()
  assert.deepEqual(Buffer.from(next.rgb, 'base64'), f.peek.colors)
  assert.equal(f.peek.clients.size, 1)
  await b.close()
  for (let i = 0; i < 40 && f.peek.clients.size; i++) await delay(25)
  assert.equal(f.peek.clients.size, 0)
  assert.equal(f.writes.length, 0)
  assert.deepEqual(f.peek.subscriptions, [{ lv: true }])
})

test('partial output is rejected instead of fabricating colors', async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  f.peek.colors = Buffer.alloc(3 * 150)
  const a = await watch(f)
  const frame = await a.frame()
  assert.match(frame.error, /one color per LED/)
  assert.equal(frame.retry, false)
  assert.equal(frame.rgb, undefined)
  assert.equal(f.writes.length, 0)
  await a.close()
})

test('confirmed changes reach Peek even if WLED omits its state notifications', async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  const viewer = await watch(f)
  const call = (path, body) =>
    fetch(f.url + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  const first = await viewer.frame()
  assert.equal(first.on, true)
  // The simulated socket keeps sending identical RGB values and no state messages.
  // Each change in metadata should still trigger a frame before the next heartbeat.
  assert.equal((await call('power', { on: false })).status, 200)
  const off = await viewer.frame()
  assert.equal(off.on, false)
  assert.equal(off.brightness, 0)
  const look = { fx: 80, bri: 80, sx: 45, ix: 72, colors: ['#ffd498', '#000000', '#000000'], pal: 52 }
  assert.equal((await call('apply', { look, count: 300 })).status, 200)
  const on = await viewer.frame()
  assert.equal(on.effect, 'Twinklefox')
  assert.equal(on.on, true)
  assert.equal(on.brightness, 204)
  f.device.state.seg[0].fx = 9
  f.device.state.bri = 51
  assert.equal((await call('controller')).status, 200)
  const polled = await viewer.frame()
  assert.equal(polled.effect, 'Rainbow')
  assert.equal(polled.brightness, 51)
  assert.equal(f.writes.length, 2)
  await viewer.close()
})

test('invalid controller brightness clears the feed and reports a failed status', async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  const viewer = await watch(f)
  assert.equal((await viewer.frame()).brightness, 160)
  f.device.state.bri = -1
  const response = await fetch(f.url + '/api/controller', { headers })
  assert.equal(response.status, 502)
  const frame = await viewer.frame()
  assert.equal(frame.retry, false)
  assert.match(frame.error, /Unexpected WLED output/)
  assert.equal(frame.rgb, undefined)
  await viewer.close()
})

test('a late status poll cannot revert a newer socket notification or power confirmation', async (t) => {
  let release
  const f = await fixture({
    beforeReadReply: (number) =>
      number > 1 &&
      new Promise((resolve) => {
        release = resolve
      }),
  })
  t.after(() => {
    release?.()
    return f.close()
  })
  const viewer = await watch(f)
  assert.equal((await viewer.frame()).on, true)
  for (const socket of [true, false]) {
    release = undefined
    const stale = fetch(f.url + '/api/controller', { headers })
    for (let i = 0; i < 100 && !release; i++) await delay(10)
    assert.ok(release)
    if (socket) {
      f.device.state.on = false
      f.peek.notify()
    } else {
      const response = await fetch(f.url + '/api/power', {
        headers: { ...headers, 'Content-Type': 'application/json' },
        method: 'POST',
        body: JSON.stringify({ on: true }),
      })
      assert.equal(response.status, 200)
    }
    assert.equal((await viewer.frame()).on, !socket)
    release()
    assert.equal((await (await stale).json()).on, socket)
    f.peek.colors[0]++
    assert.equal((await viewer.frame()).on, !socket)
  }
  await viewer.close()
})
