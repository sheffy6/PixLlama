import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'

const version = 'v' + JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version
const unavailable = { managed: false, tag: version, automatic: false, unstable: false }
const fail = (message) => Object.assign(new Error(message), { status: 409 })

export function bridge() {
  if (!process.send || process.env.PIXLLAMA_CHILD !== '1')
    return {
      blocked: () => false,
      request: async (action) => {
        if (action) throw fail('Start PixLlama with npm start to manage updates.')
        return unavailable
      },
    }
  let frozen = process.env.PIXLLAMA_TRIAL === '1'
  const pending = new Map()
  process.on('disconnect', () => process.exit(1))
  process.on('message', (m) => {
    if (m.type === 'unfreeze') frozen = false
    if (m.type === 'freeze') {
      const ok = !!idle()
      if (!m.checkOnly) frozen = ok
      process.send({ type: 'idle', id: m.id, ok })
    }
    if (m.type === 'response') pending.get(m.id)?.(m)
  })
  let idle = () => false
  return {
    blocked: () => frozen,
    start(check) {
      idle = check
      process.send({ type: 'listening' })
    },
    request(action) {
      const id = randomUUID()
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => finish({ error: 'Update service unavailable.' }), 10000)
        function finish({ state, error }) {
          clearTimeout(timeout)
          pending.delete(id)
          if (error) reject(fail(error))
          else resolve(state)
        }
        pending.set(id, finish)
        process.send({ type: 'request', id, action })
      })
    },
  }
}
