import { fork } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { get } from 'node:https'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { demand } from './releases.mjs'

// The web process never receives a shell, GitHub credentials or an install path from the browser.
export function workers({ dataDir, ca, request, lost, env = process.env }) {
  let current
  function signal(child, type) {
    if (child?.connected) child.send({ type })
  }
  async function stop() {
    const child = current
    current = null
    if (!child || child.exitCode != null || child.signalCode) return
    const done = once(child, 'exit')
    child.kill()
    const timeout = setTimeout(() => child.kill('SIGKILL'), 4000)
    try {
      await done
    } finally {
      clearTimeout(timeout)
    }
  }
  function wait(child, type, id, ms) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(fail, ms)
      function cleanup() {
        clearTimeout(timeout)
        child.off('message', message)
        child.off('exit', fail)
        child.off('error', fail)
      }
      function fail() {
        cleanup()
        reject(new Error('PixLlama did not respond.'))
      }
      function message(m) {
        if (m?.type !== type || m.id !== id) return
        cleanup()
        resolve(m)
      }
      child.on('message', message)
      child.once('exit', fail)
      child.once('error', fail)
    })
  }
  async function freeze(checkOnly = false) {
    const child = current
    const id = randomUUID()
    const done = wait(child, 'idle', id, 6000)
    child.send({ type: 'freeze', id, checkOnly })
    return (await done).ok
  }
  function probe(path) {
    return new Promise((resolve, reject) => {
      const req = get(
        {
          hostname: 'localhost',
          family: 4,
          port: Number(env.PORT || 4174),
          path,
          agent: false,
          ca,
          headers: { 'X-PixLlama': 'studio' },
          signal: AbortSignal.timeout(5000),
        },
        (res) => {
          const chunks = []
          res.on('data', (c) => chunks.push(c))
          res.on('error', reject)
          res.on('end', () =>
            res.statusCode === 200
              ? resolve(Buffer.concat(chunks))
              : reject(new Error('Health check failed.')),
          )
        },
      )
      req.on('error', reject)
    })
  }
  async function start(dir, trial = false) {
    demand(!current, 'Already running.')
    const child = fork(join(dir, 'server.mjs'), [], {
      execArgv: [],
      env: { ...env, STUDIO_DATA_DIR: dataDir, PIXLLAMA_CHILD: '1', PIXLLAMA_TRIAL: trial ? '1' : '0' },
    })
    current = child
    let ready = false
    child.on('exit', () => {
      if (current === child && ready) lost()
    })
    child.on('message', (m) => {
      if (current !== child || m?.type !== 'request') return
      const answer = { id: m.id, type: 'response' }
      try {
        answer.state = request(m.action)
      } catch (err) {
        answer.error = err.publicMessage || 'Update service unavailable.'
      }
      if (child.connected) child.send(answer)
    })
    await wait(child, 'listening', undefined, 15000)
    if (trial) {
      const html = await readFile(join(dir, 'dist/index.html'))
      demand(html.length > 0 && html.equals(await probe('/')), 'Unexpected app.')
      const assets = [...html.toString().matchAll(/(?:src|href)="(\/assets\/[\w.-]+\.(?:js|css))"/g)]
      demand(
        assets.some((m) => m[1].endsWith('.js')),
        'Missing client application.',
      )
      for (const [, url] of assets) {
        const local = await readFile(join(dir, 'dist', url))
        demand(local.length > 0 && local.equals(await probe(url)), 'Incomplete client application.')
      }
      for (let i = 0; i < 3; i++) {
        demand(JSON.parse(await probe('/api/session')).role === 'owner', 'Unexpected session.')
        demand(Array.isArray(JSON.parse(await probe('/api/studio')).scenes), 'Cannot open project.')
        if (i < 2) await delay(750)
      }
    }
    demand(child.connected, 'Server exited.')
    ready = true
  }
  return { start, stop, freeze, unfreeze: () => signal(current, 'unfreeze') }
}
