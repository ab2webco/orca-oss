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

  // On m1 the line hung 72 px under the feet, its stem on bare floor: it now lands on the steward.
  it('lands on the steward, between its head and feet, when the head is too near the top', () => {
    const said = { move, x: 70, top: 59, feet: 88 }
    expect(placed({ x: said.x, top: said.top })).toHaveLength(0)
    const anchor = scene3dLineAnchorOf(said)
    expect(anchor.top).toBeGreaterThanOrEqual(said.top)
    expect(anchor.top).toBeLessThanOrEqual(said.feet)
    expect(placed(anchor)).toHaveLength(1)
  })
})
