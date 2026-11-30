import { describe, expect, it } from 'vitest'
import { scene3dLineAnchorOf } from './Scene3dStewardLine'
import { layoutTeamSceneBubbles } from './team-scene-bubble-layout'

const move = { at: 1, lift: 'raise', to: 'Opus 5.5 · high', moment: 'edit' } as const
// A three-line bubble at its 170 px cap, as the steward's line wraps on a narrow panel.
const bubble = { key: 'steward', width: 170, height: 58, yields: true }
const placed = (anchor: { x: number; top: number }) =>
  layoutTeamSceneBubbles([{ ...bubble, anchor }], { width: 220, height: 267 })

describe('the steward line in a 3D scene (ORCA-1386)', () => {
  it('hangs over the head when there is room above it', () => {
    const said = { move, x: 108, top: 177, feet: 220 }
    expect(scene3dLineAnchorOf(said)).toEqual({ x: 108, top: 177 })
    expect(placed(scene3dLineAnchorOf(said))).toHaveLength(1)
  })

  // Measured with the real Office stage at the 220 px panel: the head 65 px from the top.
  it('hangs under the feet when the head is too near the top, so the bubble is placed', () => {
    const said = { move, x: 70, top: 65, feet: 105 }
    expect(placed({ x: said.x, top: said.top })).toHaveLength(0)
    const anchor = scene3dLineAnchorOf(said)
    expect(anchor.top).toBeGreaterThan(said.feet)
    const [box] = placed(anchor)
    expect(box!.top).toBeGreaterThanOrEqual(said.feet)
  })
})
