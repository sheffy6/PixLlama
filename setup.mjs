import { isIPv4 } from 'node:net'
import { lookup } from 'node:dns/promises'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { resolve } from 'node:path'
import Bonjour from 'bonjour-service'
import { privateIp } from './transport.mjs'

function reject(message, status = 400) {
  throw Object.assign(new Error(message), { status })
}

// Only query the WLED DNS-SD service. An announcement is a suggestion,
// never authorization to contact a device or change the active target.
export function discover() {
  return new Promise((done) => {
    const results = new Map()
    const mdns = new Bonjour({}, finish)
    mdns.server.mdns.on('error', finish)
    const browser = mdns.find({ type: 'wled', protocol: 'tcp' }, (service) => {
      if (service.port !== 80 || results.size >= 20) return
      const address = service.addresses?.find((a) => isIPv4(a) && privateIp(a))
      if (address) results.set(address, { address, name: String(service.name || 'WLED').slice(0, 60) })
    })
    const timer = setTimeout(finish, 3000)
    let finished = false
    function finish() {
      if (finished) return
      finished = true
      clearTimeout(timer)
      browser.stop()
      mdns.destroy()
      done([...results.values()])
    }
  })
}

export async function localTarget(input, resolveHost = lookup) {
  if (typeof input !== 'string' || input.length > 100) reject('Enter a WLED address.')
  const host = input
    .trim()
    .toLowerCase()
    .replace(/^http:\/\//, '')
    .replace(/(:80)?\/?$/, '')
  let ip = host
  if (/^[a-z0-9][a-z0-9-]{0,62}\.local$/.test(host)) {
    try {
      ip = (await resolveHost(host, { family: 4 })).address
    } catch {
      reject('Name not found. Try the controller’s local IPv4 address.', 404)
    }
  }
  if (!isIPv4(ip) || !privateIp(ip))
    reject('Enter a local IPv4 address (e.g. 192.168.1.50) or a .local hostname on HTTP port 80.')
  // Pin the checked address. No DNS lookups after validation, even for Peek.
  return 'http://' + ip
}

export function details(d) {
  const seg = d.state?.seg
  return {
    name: typeof d.info?.name === 'string' ? d.info.name.slice(0, 60) : 'WLED',
    version: String(d.info?.ver || 'unknown').slice(0, 40),
    count: d.info?.leds?.count,
    segments: seg?.length,
    frozen: !!seg?.[0]?.frz,
    peek: d.info?.ws !== -1,
    rgbw: !!(d.info?.leds?.rgbw || d.info?.leds?.wv),
    effects: Array.isArray(d.effects) ? d.effects.length : 0,
    ready:
      seg?.length === 1 &&
      seg[0].start === 0 &&
      seg[0].stop === d.info?.leds?.count &&
      seg[0].grp === 1 &&
      !seg[0].spc &&
      !seg[0].mi &&
      !seg[0].of &&
      !d.info?.live,
  }
}

export async function probe(address) {
  const url = await localTarget(address)
  try {
    const res = await fetch(url + '/json', { redirect: 'error', signal: AbortSignal.timeout(4000) })
    if (!res.ok) throw Error()
    let bytes = 0
    const chunks = []
    for await (const chunk of res.body) {
      if ((bytes += chunk.length) > 512 * 1024) throw Error()
      chunks.push(chunk)
    }
    const data = JSON.parse(Buffer.concat(chunks))
    const info = details(data)
    if (
      !data.info?.ver ||
      typeof data.state?.on !== 'boolean' ||
      !Array.isArray(data.state.seg) ||
      !info.segments ||
      !info.effects ||
      !Number.isInteger(info.count) ||
      info.count < 1
    )
      throw Error()
    return { url, info }
  } catch {
    reject('No WLED response. Check the address and try again.', 502)
  }
}

export async function configuration(dataDir, initial, existing, network = { discover, probe }) {
  const file = resolve(dataDir, 'controller-settings.json')
  const forcedPreview = initial === ''
  let stored
  try {
    stored = JSON.parse(await readFile(file, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  let current = forcedPreview ? '' : (stored?.url ?? initial)
  let complete = stored?.complete ?? !!(existing || initial)
  let pending = false,
    discovery
  function summary() {
    return { needsSetup: !complete, host: current ? new URL(current).host : '', forcedPreview }
  }
  return {
    initial: current,
    summary,
    async handle(data, check, change) {
      if (data?.action === 'discover' && !forcedPreview) {
        discovery ??= network.discover().finally(() => {
          discovery = undefined
        })
        return { devices: await discovery }
      }
      if (data?.action === 'probe' && !forcedPreview) {
        const { url, info } = await network.probe(data.address)
        return { ...info, address: new URL(url).host }
      }
      if (pending) reject('Another device is updating Settings. Try again.', 409)
      pending = true
      try {
        let next = current
        if (data?.action === 'connect' && !forcedPreview) {
          next = (await network.probe(data.address)).url
        } else if (data?.action === 'disconnect' && !forcedPreview) next = ''
        else if (data?.action !== 'finish') reject('Invalid setup option.')
        check()
        const persist = async () => {
          const value = {
            complete: true,
            ...(data.action === 'finish'
              ? stored?.url != null
                ? { url: stored.url }
                : {}
              : { url: next }),
          }
          await writeFile(file + '.tmp', JSON.stringify(value), { mode: 0o600 })
          check()
          await rename(file + '.tmp', file)
          stored = value
          current = next
          complete = true
        }
        if (next !== current) await change(next, persist)
        else await persist()
        return summary()
      } finally {
        pending = false
      }
    },
  }
}
