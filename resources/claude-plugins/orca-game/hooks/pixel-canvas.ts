import { isRasterText } from './game-strings'

// A cell is [codepoint, foreground, background]; UPPER_HALF packs two pixels per cell.
export const UPPER_HALF = 0x2580

export const hash = (x: number, y: number): number => {
  let h = (x * 374761393 + y * 668265263) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return (h ^ (h >>> 16)) >>> 0
}

export const mix = (a: number, b: number, t: number): number => {
  const channel = (shift: number) =>
    Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t)
  return (channel(16) << 16) | (channel(8) << 8) | channel(0)
}

export const mod = (n: number, m: number): number => ((n % m) + m) % m

// Why: one wide glyph (a CJK name or file an agent reports) makes the Raster refuse the frame.
export const glyphCell = (glyph: string, color: number, background: number): number[] => [
  isRasterText(glyph) ? (glyph.codePointAt(0) ?? 0x20) : 0x3f,
  color,
  background
]
