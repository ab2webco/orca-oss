import { rasterGlyphsOf } from './game-strings'
import type { PlacedMember } from './hd-party'
import type { ThoughtBox } from './hd-thought'

// What hd writes over its pixels: the waiting `!` and labels.
const WAITING = 0xff4a4a
const WAITING_DIM = 0xffb0a8
const PLATE = 0x1a1a24

/** The clouds on screen: the hero's first, then the advisor's. */
export type Clouds = readonly (ThoughtBox | undefined)[]

const isNearBox = (boxes: Clouds, row: number, from: number, to: number): boolean =>
  boxes.some(
    (box) =>
      box !== undefined &&
      row >= box.row - 1 &&
      row <= box.row + box.lines &&
      to > box.left - 3 &&
      from <= box.right + 3
  )
/** A pulsing `!` over each teammate waiting on the person, clear of the cloud. */
export const waitingMarksInto = (
  grid: number[][],
  columns: number,
  members: readonly PlacedMember[],
  spriteWidth: number,
  tick: number,
  boxes: Clouds
): void => {
  for (const one of members) {
    if (one.member.state !== 'waiting') {
      continue
    }
    const row = Math.max(0, Math.floor(one.top / 2) - 1)
    const x = one.left + Math.floor(spriteWidth / 2)
    const at = row * columns + x
    if (grid[at] !== undefined && !isNearBox(boxes, row, x - 2, x + 3)) {
      grid[at] = [0x21, Math.floor(tick / 4) % 2 === 0 ? WAITING : WAITING_DIM, grid[at]?.[2] ?? 0]
    }
  }
}

/** A label on a dark plate centred under `centre` on `row`. */
export const labelInto = (
  grid: number[][],
  columns: number,
  row: number,
  centre: number,
  text: string,
  color: number
): void => {
  const glyphs = rasterGlyphsOf(` ${text} `)
  if (glyphs.length > columns) {
    return
  }
  const from = Math.max(0, Math.min(columns - glyphs.length, centre - Math.ceil(glyphs.length / 2)))
  glyphs.forEach((glyph, offset) => {
    const at = row * columns + from + offset
    if (grid[at] !== undefined) {
      grid[at] = [glyph.codePointAt(0) ?? 0x20, color, PLATE]
    }
  })
}
