import { validPattern, nativePattern } from './pattern.mjs'
// Recommended effects keep a lightweight preview for browsers without WebAssembly.
export const effects = [
  [
    80,
    'Twinklefox',
    'Twinkle',
    'Individual lights gently fade in and out, like stars on a clear night.',
    52,
    'Twinkle rate',
    45,
    72,
  ],
  [
    9,
    'Rainbow',
    'Motion',
    'A continuous spectrum of color travels along the roofline.',
    11,
    'Size',
    36,
    55,
  ],
  [
    102,
    'Candle Multi',
    'Ambient',
    'Each light flickers independently between two colors, like a row of candles.',
    0,
    'Intensity',
    38,
    80,
    ['#ffb450', '#6a1500'],
  ],
  [
    38,
    'Aurora',
    'Ambient',
    'Soft ribbons of color drift across the lights and overlap.',
    55,
    'Intensity',
    18,
    62,
  ],
  [
    28,
    'Chase',
    'Motion',
    'Two colored bands chase each other around the house over a steady background.',
    0,
    'Width',
    38,
    42,
    ['#fff0d9', '#ec1423', '#12bf5b'],
  ],
  [
    51,
    'Fairytwinkle',
    'Twinkle',
    'Scattered lights slowly brighten and dim at different times.',
    36,
    'Intensity',
    46,
    58,
  ],
  [
    15,
    'Running',
    'Motion',
    'Waves of two colors roll smoothly along the lights.',
    0,
    'Wave width',
    33,
    35,
    ['#ff3891', '#4329ff'],
  ],
  [
    0,
    'Solid',
    'Ambient',
    'A steady wash of a single color across all your lights.',
    0,
    '',
    0,
    0,
    ['#ffd598'],
  ],
  [
    81,
    'Twinklecat',
    'Twinkle',
    'Lights flash on quickly, then slowly fade back to darkness.',
    49,
    'Twinkle rate',
    35,
    65,
  ],
  [
    3,
    'Wipe',
    'Motion',
    'One color sweeps across the roofline, then the second follows.',
    0,
    'Intensity',
    38,
    45,
    ['#00dba5', '#5a2dff'],
  ],
  [
    2,
    'Breathe',
    'Ambient',
    'The whole house gently pulses between two colors in unison.',
    0,
    '',
    38,
    0,
    ['#be85ff', '#150238'],
  ],
  [
    74,
    'Colortwinkles',
    'Twinkle',
    'New points of color appear and fade at random across the roofline.',
    13,
    'Spawn speed',
    52,
    68,
  ],
  [
    83,
    'Solid Pattern',
    'Ambient',
    'Two alternating colors repeat in fixed groups. Adjust how many lights use each color.',
    0,
    'Second color size',
    4,
    4,
    ['#ff0c20', '#fff5d5'],
  ],
  [
    13,
    'Theater',
    'Motion',
    'Evenly spaced lights step forward one position at a time.',
    0,
    'Gap size',
    31,
    8,
    ['#ffb04b', '#270500'],
  ],
  [
    20,
    'Sparkle',
    'Twinkle',
    'Single lights flash at random against a steady background.',
    0,
    '',
    45,
    0,
    ['#ffffff', '#136acd'],
  ],
  [
    56,
    'Tri Fade',
    'Ambient',
    'All lights blend from one color into the next in a three-color loop.',
    0,
    '',
    28,
    0,
    ['#f02834', '#ffc760', '#19bd50'],
  ],
  [
    37,
    'Chase 2',
    'Motion',
    'Bands of two alternating colors move along the lights.',
    0,
    'Width',
    42,
    52,
    ['#f13835', '#20bf72'],
  ],
  [
    11,
    'Scan Dual',
    'Motion',
    'Two mirrored beams sweep back and forth from each end.',
    0,
    'Width',
    35,
    46,
    ['#3af4ea', '#000410'],
  ],
  [
    97,
    'Plasma',
    'Motion',
    'Two waves collide and pull shifting bands of color across the roofline.',
    36,
    'Intensity',
    42,
    71,
  ],
  [
    107,
    'Noise Pal',
    'Ambient',
    'An evolving field of color rolls gently along the lights.',
    13,
    'Scale',
    30,
    58,
  ],
  [115, 'Blends', 'Ambient', 'Soft pools of changing color melt into one another.', 49, 'Blend', 29, 64],
  [
    101,
    'Pacifica',
    'Ambient',
    'Layered waves of color rise and fall like ocean swells.',
    51,
    'Intensity',
    42,
    67,
  ],
  [
    65,
    'Palette',
    'Motion',
    'A continuous gradient of palette colors scrolls along the lights.',
    50,
    'Scale',
    28,
    48,
  ],
].map(([id, name, category, description, pal, secondary, sx, ix, colors]) => ({
  id,
  name,
  category,
  description,
  pal,
  secondary,
  sx,
  ix,
  colors,
}))

// Chase 2 uses WLED's byte-valued Speed and Width controls. Each step moves
// the bands forward one LED. The third color in older scenes is unused.
export function chase2ColorIndex(led, seconds, speed, intensity) {
  const width = 1 + Math.floor(intensity / 16)
  const step = Math.floor((seconds * 1000) / (305 - speed))
  return Math.floor((led - step) / width) & 1
}

// Representative colors from the controller's built-in palette previews.
export const palettes = [
  [52, 'C9 2', 'Holiday lights', 'ff1527 ffac24 08ca53 2971ff ff660f'],
  [48, 'C9', 'Vintage C9', 'ed180c ff781e 14ad31 3833f0'],
  [31, 'Jul', 'Red & green', 'f40a14 1d9b64 97d871 c90612'],
  [36, 'Icefire', 'Icefire', '091056 0261ee 26aaff 94daff ffffff'],
  [11, 'Rainbow', 'Rainbow', 'ff1818 ff7512 ffdf00 00e94f 00cef3 3200ff b900ff ff109a'],
  [55, 'Aurora 2', 'Northern lights', '06cb32 8dff09 17e4aa ff4880 9c44fd'],
  [50, 'Aurora', 'Aurora', '05144e 08d653 00fa0a 00ed81 015347'],
  [9, 'Ocean', 'Ocean', '101085 000adf 119999 0893ff 72ffdf 10dbff'],
  [51, 'Atlantica', 'Atlantica', '001021 002944 005b79 007875 00a575 4fc29b'],
  [13, 'Sunset', 'Sunset', 'f2130b ff9700 fb5965 c500cb 5400d2 0406f5'],
  [35, 'Fire', 'Fire', '630402 cc2205 ff6906 ffab0a ffe645 ffffe3'],
  [49, 'Sakura', 'Sakura', 'ec1608 ff552f ee2255 ff6f92 f5061a'],
  [20, 'Pastel', 'Pastel', '529cde 73d7af cdf689 ffee68 f78394'],
  [2, '* Color 1', 'Single color', 'ffd498'],
  [5, '* Colors Only', 'Custom colors', 'ff1427 fff3d8 0cc35b'],
].map(([id, name, label, hex]) => ({
  id,
  name,
  label,
  colors: String(hex)
    .split(' ')
    .map((c) => '#' + c),
}))

// WLED identifies resources by slot. Retain the original name as well so a
// firmware change cannot silently reassign a saved design or visibility rule.
const byte = (n) => Number.isInteger(n) && n >= 0 && n <= 255
const named = (s) =>
  typeof s === 'string' &&
  !!s.trim() &&
  s.length <= 80 &&
  !/[\x00-\x1f\x7f]/.test(s) &&
  !/^(RSVD|reserved)$/i.test(s.trim())

export function validVisibility(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2)
    return false
  return ['effects', 'palettes'].every((kind) => {
    const group = value[kind]
    return (
      group &&
      typeof group === 'object' &&
      !Array.isArray(group) &&
      Object.keys(group).length <= 512 &&
      Object.entries(group).every(([key, flag]) => {
        const i = key.indexOf(':')
        return (
          i > 0 &&
          byte(Number(key.slice(0, i))) &&
          /^\d+$/.test(key.slice(0, i)) &&
          named(key.slice(i + 1)) &&
          typeof flag === 'boolean'
        )
      })
    )
  })
}

// Parse only display labels, compatibility flags and numeric defaults. Never
// replay metadata as commands or let it set segment geometry, power or timing.
export function effectMetadata(text) {
  if (typeof text !== 'string' || text.length > 1024) return
  const [params = '', colors = '', palette = '', flags = '', init = ''] = text.split(';')
  const labels = (raw, fallback) => {
    const parts = raw.split(',')
    return fallback.map((label, i) => (parts[i] === '!' ? label : (parts[i] || '').trim().slice(0, 45)))
  }
  const defaults = {}
  for (const part of (flags.includes('=') ? flags : init).split(',')) {
    const match = /^(sx|ix|pal|c[123]|o[123])=(\d{1,3})$/.exec(part)
    if (match && byte(+match[2])) defaults[match[1]] = +match[2]
  }
  return {
    labels: labels(text ? params : '!,!', [
      'Speed',
      'Intensity',
      'Custom 1',
      'Custom 2',
      'Custom 3',
      'Option 1',
      'Option 2',
      'Option 3',
    ]),
    colors: labels(text ? colors : '!,!,!', ['Color 1', 'Color 2', 'Color 3']),
    palette: !text || !!palette,
    audio: /[vf]/.test(flags),
    matrix: flags.includes('2'),
    incompatible: /[23]/.test(flags) && !flags.includes('1') && !flags.includes('='),
    defaults,
  }
}

export function paletteColors(stops) {
  if (
    !Array.isArray(stops) ||
    stops.length < 2 ||
    stops.length > 32 ||
    !stops.every((c) => Array.isArray(c) && c.length === 4 && c.every(byte))
  )
    return
  return stops.map(
    (c) =>
      '#' +
      c
        .slice(1)
        .map((n) => n.toString(16).padStart(2, '0'))
        .join(''),
  )
}

export function discoverLibrary(device, metadata, bank) {
  const extraEffects = [],
    extraPalettes = []
  const missingEffects = effects.filter((e) => device.effects?.[e.id] !== e.name).map((e) => e.id)
  const missingPalettes = palettes.filter((p) => device.palettes?.[p.id] !== p.name).map((p) => p.id)
  const paletteIds = new Set()
  for (let id = 0; id < 256; id++) {
    const name = device.palettes?.[id] || (id >= 128 && bank.has(id) ? 'Custom ' + id : '')
    if (!named(name)) continue
    const colors = id <= 5 ? [] : (bank.get(id) ?? [])
    if (id >= 128 && !colors.length) continue
    paletteIds.add(id)
    if (palettes.some((p) => p.id === id && p.name === name)) continue
    extraPalettes.push({ id, name, label: name.replace(/^\* /, ''), colors })
  }
  for (let id = 0; id < 256; id++) {
    const name = device.effects?.[id]
    const meta = effectMetadata(metadata?.[id])
    if (!named(name) || !meta || effects.some((e) => e.id === id && e.name === name)) continue
    const { defaults: d } = meta
    extraEffects.push({
      id,
      name,
      meta,
      category: 'WLED',
      description: meta.incompatible
        ? 'Requires a matrix.'
        : meta.audio
          ? 'Audio reactive. Use a WLED audio source or sound simulation.'
          : 'Runs on WLED. See the output in Now playing.',
      pal: meta.palette && paletteIds.has(d.pal) ? d.pal : 0,
      sx: d.sx ?? 128,
      ix: d.ix ?? 128,
      secondary: meta.labels[1],
    })
  }
  const matrixEffects = effects.filter((e) => effectMetadata(metadata?.[e.id])?.matrix).map((e) => e.id)
  return { extraEffects, extraPalettes, missingEffects, missingPalettes, matrixEffects }
}

export function nativeOptions(defaults, segment = {}) {
  const value = (key, fallback) => segment[key] ?? defaults[key] ?? fallback
  return {
    c1: value('c1', 128),
    c2: value('c2', 128),
    c3: Math.min(31, value('c3', 16)),
    o1: !!value('o1', 0),
    o2: !!value('o2', 0),
    o3: !!value('o3', 0),
  }
}

function validOptions(opts) {
  return (
    opts &&
    typeof opts === 'object' &&
    Object.keys(opts).length === 6 &&
    byte(opts.c1) &&
    byte(opts.c2) &&
    byte(opts.c3) &&
    opts.c3 <= 31 &&
    [opts.o1, opts.o2, opts.o3].every((v) => typeof v === 'boolean')
  )
}

export function validLook(d, allowCustom = false) {
  if (d && typeof d === 'object' && 'blocks' in d)
    return (
      !('fx' in d || 'native' in d || 'options' in d || 'paletteName' in d || 'swatches' in d) &&
      validPattern(d)
    )
  const effect = effects.find((e) => e.id === d?.fx)
  const native = d?.native !== undefined
  if (
    native &&
    (!byte(d.fx) || !named(d.native) || effect?.name === d.native || !validOptions(d.options))
  )
    return false
  if (!native && (!effect || d.options !== undefined)) return false
  const sampled =
    Array.isArray(d.swatches) &&
    d.swatches.length >= 2 &&
    d.swatches.length <= 32 &&
    d.swatches.every((v) => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v))
  const expanded = d.paletteName !== undefined
  const custom = byte(d.pal) && d.pal >= 128 && sampled && (allowCustom || expanded)
  if (
    expanded &&
    (!named(d.paletteName) ||
      !byte(d.pal) ||
      (d.pal >= 128 && !custom) ||
      palettes.some((p) => p.id === d.pal && p.name === d.paletteName))
  )
    return false
  if (d.swatches !== undefined && !custom && !(expanded && sampled)) return false
  const pct = (n) => Number.isInteger(n) && n >= 0 && n <= 100
  const size = (n) => Number.isInteger(n) && n >= 1 && n <= 256
  return (
    pct(d.bri) &&
    d.bri > 0 &&
    (native
      ? byte(d.sx) && byte(d.ix)
      : d.fx === 83
        ? size(d.sx) && size(d.ix)
        : pct(d.sx) && pct(d.ix)) &&
    (!native && effect.pal === 0
      ? d.pal === 0 && !expanded
      : !native && d.fx === 9
        ? d.pal === 11 && !expanded
        : (native && d.pal === 0) || expanded || custom || palettes.some((p) => p.id === d.pal)) &&
    Array.isArray(d.colors) &&
    d.colors.length === 3 &&
    d.colors.every((v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))
  )
}

// The controller and preview must use identical units, including the two
// one-based group lengths and WLED's raw byte controls for discovered effects.
export function effectBytes(d) {
  const value = (n) => (d.native ? n : d.fx === 83 ? n - 1 : Math.round((n * 255) / 100))
  return { sx: value(d.sx), ix: value(d.ix) }
}

export function nativeState(d, device, ownPixels = false, allowCustom = false, metadata) {
  if (!validLook(d, allowCustom)) throw new Error('Invalid effect settings.')
  const seg = device.state.seg
  const count = device.info.leds.count
  if (
    seg.length !== 1 ||
    seg[0].start !== 0 ||
    seg[0].stop !== count ||
    seg[0].grp !== 1 ||
    seg[0].spc !== 0 ||
    seg[0].mi ||
    seg[0].of ||
    (seg[0].frz && !ownPixels) ||
    device.info.live
  )
    throw new Error(
      'WLED must use one full-length, ungrouped segment that isn’t frozen or receiving real-time input.',
    )
  const byte = (pct) => Math.round((pct * 255) / 100)
  const blocks = d.blocks
  const fx = blocks ? nativePattern(blocks) : d.fx
  if (fx === null) return null
  const pal = blocks ? 0 : d.pal
  const name =
    (!blocks && d.native) || (fx === 84 ? 'Solid Pattern Tri' : effects.find((e) => e.id === fx).name)
  if (!blocks && d.native) {
    const meta = effectMetadata(metadata?.[fx])
    if (!meta || meta.incompatible || (!meta.palette && pal))
      throw new Error('This effect is unavailable for a strip. Refresh the Effect Library.')
  }
  const paletteName = (!blocks && d.paletteName) || palettes.find((p) => p.id === pal)?.name
  if (
    device.effects?.[fx] !== name ||
    (pal >= 128 && d.paletteName && d.paletteName !== (device.palettes?.[pal] || 'Custom ' + pal)) ||
    (pal < 128 && (pal || (!blocks && d.paletteName)) && device.palettes?.[pal] !== paletteName)
  )
    throw new Error('This WLED version doesn’t include the selected effect or palette.')
  const colors = blocks ? [0, 1, 2].map((i) => blocks[i]?.color ?? '#000000') : d.colors
  const col = colors.map((v) =>
    v
      .slice(1)
      .match(/../g)
      .map((h) => parseInt(h, 16)),
  )
  let sx, ix
  if (blocks) {
    sx = fx === 83 ? blocks[0].length - 1 : 0
    ix = fx === 84 ? (blocks[0].length - 1) * 32 : fx === 83 ? blocks[1].length - 1 : 0
  } else {
    ;({ sx, ix } = effectBytes(d))
  }
  return {
    on: true,
    bri: byte(d.bri),
    v: true,
    tt: 0, // Skip the fade for this command only, preserving WLED's default.
    seg: [
      {
        id: seg[0].id,
        on: true,
        bri: 255,
        fx,
        pal,
        col,
        sx,
        ix,
        ...(ownPixels && { frz: false }),
        ...(!blocks && d.native
          ? {
              c1: d.options.c1,
              c2: d.options.c2,
              c3: d.options.c3,
              o1: d.options.o1,
              o2: d.options.o2,
              o3: d.options.o3,
            }
          : { o1: false, o2: false, o3: false }),
      },
    ],
  }
}
