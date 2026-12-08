// The crown the lead wears in the Team panel's Pixel scene.

const CROWN = ['G.GG.G', 'GGRRGG'] as const
const GOLD = 0xffd84a
const GOLD_DARK = 0xc9962a
const JEWEL = 0xd83a2e
export const CROWN_WIDTH = CROWN[0].length
export const LEAD_GOLD = GOLD

// Why `:` too: it backs a gap with ink, so it is no art the crown can stand on.
const spanOf = (row: string): number => row.replace(/[.#:]/g, '').length

/** Where the crown sits: centred on the sprite's first row wide enough to hold it. */
export const crownAtOf = (
  rows: readonly string[],
  left: number,
  top: number
): { left: number; top: number } => {
  const wide = rows.findIndex((row) => spanOf(row) >= CROWN_WIDTH)
  const first = Math.max(0, wide !== -1 ? wide : rows.findIndex((row) => spanOf(row) > 0))
  const row = rows[first] ?? ''
  const from = row.search(/[^.#:]/)
  const to = row.search(/[^.#:][.#:]*$/)
  const centre = from < 0 ? row.length / 2 : (from + to) / 2
  return {
    left: left + Math.round(centre - (CROWN_WIDTH - 1) / 2),
    top: top + first - CROWN.length
  }
}

export const crownPixel = (x: number, y: number, left: number, top: number): number | undefined => {
  if (y < top || x < left) {
    return undefined
  }
  const glyph = CROWN[y - top]?.[x - left]
  if (glyph === undefined || glyph === '.') {
    return undefined
  }
  if (glyph === 'R') {
    return JEWEL
  }
  return y - top === 1 && (x - left === 0 || x - left === CROWN_WIDTH - 1) ? GOLD_DARK : GOLD
}
