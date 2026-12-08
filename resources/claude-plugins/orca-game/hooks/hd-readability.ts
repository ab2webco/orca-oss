import type { Daylight } from './hd-daylight'
import { luminanceOf, withLuminance } from './hd-lightness'
import { mix } from './pixel-canvas'

// What keeps any scene readable, computed from its own look: the backdrop muted behind the
// figures, and a floor apart from the land. Hard edges only.

/** The least lightness between the walking strip and the land right behind it. */
export const GROUND_FLOOR = 12

const COOL = 0x5a6a8c

/** A far or mid layer colour muted and cooled toward the night, at its own luminance. */
export const pushedBackOf = (color: number, light: Daylight): number => {
  const own = luminanceOf(color)
  const r = (color >> 16) & 255
  const g = (color >> 8) & 255
  const b = color & 255
  const grey = Math.round(0.299 * r + 0.587 * g + 0.114 * b)
  const muted = mix(color, (grey << 16) | (grey << 8) | grey, 0.45 + light.night * 0.35)
  return withLuminance(mix(muted, COOL, light.night * 0.15), own)
}
