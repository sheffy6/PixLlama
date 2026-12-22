// A block is one or more consecutive LEDs of the same color. Black is an unlit gap.
export function validPattern(d) {
  return (
    Number.isInteger(d?.bri) &&
    d.bri >= 1 &&
    d.bri <= 100 &&
    Array.isArray(d.blocks) &&
    d.blocks.length > 0 &&
    d.blocks.length <= 32 &&
    d.blocks.every(
      (b) =>
        Number.isInteger(b?.length) &&
        b.length >= 1 &&
        b.length <= 5000 &&
        typeof b.color === 'string' &&
        /^#[a-f0-9]{6}$/i.test(b.color),
    )
  )
}

export function repeatSize(blocks) {
  return blocks.reduce((sum, b) => sum + b.length, 0)
}

// Used by the house, scene thumbnails, and the WLED pixel writer. Truncate
// only the final partial repeat, never restart at a corner or a cable gap.
export function pixels(blocks, count) {
  if (!blocks.length || !blocks.every((b) => Number.isInteger(b.length) && b.length > 0))
    throw new RangeError('Provide at least one group with a positive whole number of LEDs.')
  const colors = []
  while (colors.length < count) {
    for (const b of blocks) {
      const end = Math.min(count, colors.length + b.length)
      while (colors.length < end) colors.push(b.color)
      if (colors.length === count) break
    }
  }
  return colors
}

export function nativePattern(blocks) {
  if (blocks.length === 1) return 0
  if (blocks.length === 2 && blocks.every((b) => b.length <= 256)) return 83
  if (blocks.length === 3 && blocks.every((b) => b.length === blocks[0].length && b.length <= 8))
    return 84
  return null
}
