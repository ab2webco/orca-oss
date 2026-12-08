import { describe, expect, it } from 'vitest'

import { advisorFrameOf, petFrameOf } from '../hooks/scene-cast'
import type { SceneAdvisor, ScenePet } from '../hooks/scenes/index'

// The Team panel's Pixel scene picks the pet's and the advisor's frames here (team-scene-pixel-cast).

const PET: ScenePet = {
  name: { en: 'Wolf', es: 'Lobo' },
  frames: [
    ['W...W', 'WWWWW', 'WEWEW', '.WWW.', '.W.W.'],
    ['W...W', 'WWWWW', 'WEWEW', '.WWW.', 'W...W']
  ],
  happy: ['W...W', 'WWWWW', 'WHWHW', '.WWW.', '.W.W.'],
  colors: { W: 0x123456, E: 0x1a1a1a, H: 0xff00ff }
}

const ESCALATED = ['AAAA', 'ARRA', 'AAAA']
const ADVISOR: SceneAdvisor = {
  name: 'Golem',
  frames: [
    ['AAAA', 'AEEA', 'AAAA'],
    ['AAAA', 'EAAE', 'AAAA']
  ],
  gestures: { escalated: ESCALATED },
  colors: { A: 0x7a7a90, E: 0x101010, R: 0xd83a2e }
}

describe('the pet’s frame', () => {
  it('steps through its walk, stands on its first frame at rest and shows its happy frame petted', () => {
    expect(new Set([0, 3].map((tick) => petFrameOf(PET, tick, false, false)))).toEqual(
      new Set(PET.frames)
    )
    expect([0, 3, 7].map((tick) => petFrameOf(PET, tick, true, false))).toEqual([
      PET.frames[0],
      PET.frames[0],
      PET.frames[0]
    ])
    expect(petFrameOf(PET, 3, false, true)).toBe(PET.happy)
  })
})

describe('the advisor’s frame', () => {
  it('wears its gesture body while the gesture plays, and its idle frames otherwise', () => {
    const idle = (tick: number) => advisorFrameOf({ sprite: ADVISOR, age: 0, bubble: '' }, tick)
    expect(new Set([0, 8].map(idle))).toEqual(new Set(ADVISOR.frames))
    const playing = { sprite: ADVISOR, gesture: 'escalated' as const, age: 2, bubble: '' }
    expect(advisorFrameOf(playing, 0)).toBe(ESCALATED)
    expect(advisorFrameOf(playing, 8)).toBe(ESCALATED)
  })

  it('keeps its idle frames for a gesture its scene does not dress', () => {
    const pose = { sprite: ADVISOR, gesture: 'approved' as const, age: 2, bubble: '' }
    expect(advisorFrameOf(pose, 0)).toBe(ADVISOR.frames[0])
  })
})
