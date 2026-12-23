// Generate only the identifiers and capabilities PixLlama uses to match controller data.
import { readFileSync, writeFileSync } from 'node:fs'
import { effectMetadata } from '../src/catalog.mjs'
const root = new URL('../public/assets/wled/', import.meta.url)
const bytes = readFileSync(new URL('effects.wasm', root))
const mod = await WebAssembly.compile(bytes)
const x = new WebAssembly.Instance(mod, { env: { js_log10: Math.log10, js_pow: Math.pow } }).exports
x.__wasm_call_ctors()
x.init(16, 1, 1)
const names = {},
  audio = [],
  defaults = {}
for (let id = 0; id < x.modes(); id++) {
  const data = new Uint8Array(x.memory.buffer),
    start = x.modeData(id)
  const [name, raw = ''] = new TextDecoder()
    .decode(data.subarray(start, data.indexOf(0, start)))
    .split('@')
  const meta = effectMetadata(raw)
  // Image, Copy Segment, Scrolling Text and Slow Transition need features outside one strip.
  if (!name || name === 'RSVD' || [53, 77, 122, 219].includes(id) || !meta || meta.incompatible) continue
  names[id] = name
  if (meta.audio) audio.push(id)
  if (meta.defaults.pal) defaults[id] = meta.defaults.pal
}
const palettes = [],
  external = []
for (const row of readFileSync(new URL('palettes.tsv', root), 'utf8').trim().split('\n').slice(1)) {
  const [id, name, author, , , included] = row.split('\t')
  palettes[+id] = name
  if (included === 'no' || ['Nevit Dilmen', 'GMT (Wessel and Smith)'].includes(author))
    external.push(+id)
}
const index = JSON.stringify({ names, audio, defaults, palettes, external }, null, 2) + '\n'
const file = new URL('../src/preview-index.json', import.meta.url)
if (process.argv.includes('--check')) {
  if (readFileSync(file, 'utf8') !== index)
    throw new Error('Refresh preview-index.json with node engine/index.mjs')
} else writeFileSync(file, index)
