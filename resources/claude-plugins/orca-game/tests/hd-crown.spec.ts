import { describe, expect, it } from 'vitest'

import { CROWN_WIDTH, crownAtOf, crownPixel, LEAD_GOLD } from '../hooks/hd-crown'

// The Team panel's Pixel scene crowns the lead with these (team-scene-pixel-painter).

const crownOf = (left: number, top: number): (number | undefined)[][] =>
  [top - 1, top, top + 1, top + 2].map((y) =>
    Array.from({ length: CROWN_WIDTH + 2 }, (_, i) => crownPixel(left - 1 + i, y, left, top))
  )

describe('the lead’s crown', () => {
  it('is gold, with a jewel, and nothing outside its two rows', () => {
    const [above, points, band, below] = crownOf(10, 4)
    expect(above?.every((one) => one === undefined)).toBe(true)
    expect(below?.every((one) => one === undefined)).toBe(true)
    expect(points).toContain(LEAD_GOLD)
    expect(band).toContain(0xd83a2e)
    expect([points?.[0], points?.[CROWN_WIDTH + 1], band?.[0], band?.[CROWN_WIDTH + 1]]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined
    ])
  })

  it('sits centred on the head’s first row wide enough to hold it, right above that row', () => {
    const head = ['....XX....', '..XXXXXX..', '.XXXXXXXX.', '..XX..XX..']
    const at = crownAtOf(head, 20, 7)
    expect(at.top).toBe(7 + 1 - 2)
    expect(at.left).toBe(20 + Math.round(4.5 - (CROWN_WIDTH - 1) / 2))
  })
})
