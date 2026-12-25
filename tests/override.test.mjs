import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { createPlayer } from '../shows.mjs'

const check = () => {}
const list = {
  id: 'season',
  name: 'Winter',
  repeats: 0,
  cues: [{ name: 'Snow', seconds: 60, look: {} }],
}

async function schedule(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const writes = []
  const output = {
    async apply(look, count, guard, run, sceneId, beforeWrite) {
      guard()
      const tracker = beforeWrite?.((owner) => assert.equal(owner.last, writes.length)) ?? run
      writes.push(run?.list.id ?? 'manual')
      tracker.last = writes.length
      tracker.started = true
    },
  }
  const player = createPlayer(output)
  t.after(() => player.stop())
  const { runId } = await player.start(list, 300, check, true)
  const policy = (value) => player.override(player.status().override.id, value, check)
  const tick = async (minutes) => {
    t.mock.timers.tick(minutes * 60000)
    await flush()
  }
  return { player, runId, writes, policy, tick, output }
}

test('server timer survives new manual looks, runs once and cancels superseded deadlines', async (t) => {
  const { player, runId, writes, policy, tick } = await schedule(t)
  await player.takeOver({}, 300, check)
  policy('15')
  await tick(10)
  policy('30')
  await player.takeOver({}, 300, check)
  await tick(29)
  assert.equal(player.status(true).override.remainingMs, 60000)
  assert.deepEqual(writes, ['season', 'manual', 'manual'])
  await tick(1)
  assert.equal(player.status().runId, runId)
  assert.equal(player.status().override, undefined)
  assert.deepEqual(writes, ['season', 'manual', 'manual', 'season'])
  await player.takeOver({}, 300, check)
  policy('60')
  player.stop()
  await tick(61)
  assert.equal(writes.length, 5)
})

test('a completed manual playlist holds its last cue until the original schedule resumes', async (t) => {
  const { player, runId, writes, policy, tick } = await schedule(t)
  await player.start({ ...list, id: 'finite', repeats: 1 }, 300, check, false, { runId, step: 0 })
  policy('60')
  await tick(1)
  assert.equal(player.status().id, undefined)
  assert.equal(player.automationStatus().runId, runId)
  assert.equal(player.status(true).override.remainingMs, 59 * 60000)
  await tick(59)
  assert.equal(player.status().runId, runId)
  assert.deepEqual(writes, ['season', 'finite', 'season'])
})

test('failed scheduled resume reports an error without retrying or overwriting manual control', async (t) => {
  const { player, writes, policy, tick, output } = await schedule(t)
  await player.takeOver({}, 300, check)
  policy('15')
  output.apply = async () => {
    throw new Error('offline')
  }
  await tick(15)
  assert.match(player.status().error, /resume/)
  assert.equal(player.status().override.policy, 'manual')
  await tick(15)
  assert.deepEqual(writes, ['season', 'manual'])
})

test('if the controller goes offline, a paused manual playlist still shows the failed return', async (t) => {
  const { player, runId, policy, tick, output } = await schedule(t)
  const manual = await player.start({ ...list, id: 'other' }, 300, check, false, { runId, step: 0 })
  await player.transport('pause', manual.runId, manual.step, check)
  policy('15')
  output.apply = async () => {
    throw new Error('offline')
  }
  await tick(15)
  const status = player.status()
  assert.equal(status.runId, manual.runId)
  assert.equal(status.paused, true)
  assert.match(status.error, /resume/)
  assert.equal(status.override.policy, 'manual')
})

test('changing the policy while a timed return is reading WLED cancels that return', async (t) => {
  const { player, writes, policy, tick, output } = await schedule(t)
  await player.takeOver({}, 300, check)
  policy('15')
  const apply = output.apply
  const gate = Promise.withResolvers()
  output.apply = async (...args) => {
    await gate.promise
    return apply(...args)
  }
  await tick(15)
  policy('manual')
  gate.resolve()
  await flush()
  assert.equal(player.status().override.policy, 'manual')
  assert.deepEqual(writes, ['season', 'manual'])
})
