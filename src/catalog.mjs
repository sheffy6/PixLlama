import { validPattern, nativePattern } from './pattern.mjs'
// Native WLED 16 names and IDs. Only effects with a corresponding simulator
// are offered. col[1] is the background for effects that use a palette.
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

export function validLook(d, allowCustom = false) {
  if (d && typeof d === 'object' && 'blocks' in d) return !('fx' in d) && validPattern(d)
  const effect = effects.find((e) => e.id === d?.fx)
  const custom =
    allowCustom &&
    Number.isInteger(d?.pal) &&
    d.pal >= 128 &&
    d.pal <= 255 &&
    Array.isArray(d.swatches) &&
    d.swatches.length > 1 &&
    d.swatches.length <= 32 &&
    d.swatches.every((v) => typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v))
  if (d?.swatches !== undefined && !custom) return false
  const pct = (n) => Number.isInteger(n) && n >= 0 && n <= 100
  const size = (n) => Number.isInteger(n) && n >= 1 && n <= 256
  return (
    !!effect &&
    pct(d.bri) &&
    d.bri > 0 &&
    (d.fx === 83 ? size(d.sx) && size(d.ix) : pct(d.sx) && pct(d.ix)) &&
    (effect.pal === 0
      ? d.pal === 0
      : d.fx === 9
        ? d.pal === 11
        : custom || palettes.some((p) => p.id === d.pal)) &&
    Array.isArray(d.colors) &&
    d.colors.length === 3 &&
    d.colors.every((v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))
  )
}

export function nativeState(d, device, ownPixels = false, allowCustom = false) {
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
  const name = fx === 84 ? 'Solid Pattern Tri' : effects.find((e) => e.id === fx).name
  if (
    device.effects[fx] !== name ||
    (pal && !d.swatches && device.palettes[pal] !== palettes.find((p) => p.id === pal).name)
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
    sx = fx === 83 ? d.sx - 1 : byte(d.sx)
    ix = fx === 83 ? d.ix - 1 : byte(d.ix)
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
        o1: false,
        o2: false,
        o3: false,
      },
    ],
  }
}
