import { expect, it } from 'vitest'
import { layoutHeldTeamSceneBubbles, TEAM_SCENE_BUBBLE_HOLD_MS } from './team-scene-bubble-hold'

const scene = { width: 300, height: 60 }
const advisor = {
  key: 'advisor',
  anchor: { x: 200, top: 45 },
  width: 60,
  height: 25,
  align: 'end' as const,
  yields: true
}
// On this stage the lead's bubble takes the advisor's room from x 110 to 280.
const leadAt = (x: number) => ({
  key: 'lead',
  anchor: { x, top: 50, heading: 280 },
  width: 90,
  height: 25
})

/** Whether the held advisor's bubble is on the stage once its room has lasted the hold. */
function shownAfterHold(leadX: number): boolean {
  const requests = [advisor, leadAt(leadX)]
  const first = layoutHeldTeamSceneBubbles(requests, scene, {}, new Map([['advisor', null]]), 0)
  const later = layoutHeldTeamSceneBubbles(
    requests,
    scene,
    {},
    first.held,
    TEAM_SCENE_BUBBLE_HOLD_MS + 1
  )
  return later.boxes.some((box) => box.key === 'advisor')
}

it('keeps a held bubble off while a walking lead is about to take its room', () => {
  expect(shownAfterHold(100)).toBe(false)
})

// The lead walking back and forth through Jev's spot kept the bubble off for as long as it walked.
it('gives a held bubble back while the walking lead is still far from its room', () => {
  expect(shownAfterHold(40)).toBe(true)
})
