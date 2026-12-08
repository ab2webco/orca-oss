import { expect, it } from 'vitest'
import {
  layoutHeldTeamSceneBubbles,
  TEAM_SCENE_BUBBLE_BACK_MS,
  TEAM_SCENE_BUBBLE_HOLD_MS,
  type TeamSceneBubbleHeld
} from './team-scene-bubble-hold'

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
const leadAt = (x: number) => ({ key: 'lead', anchor: { x, top: 50 }, width: 90, height: 25 })

function layout(leadX: number, held: TeamSceneBubbleHeld, now: number) {
  const out = layoutHeldTeamSceneBubbles([advisor, leadAt(leadX)], scene, {}, held, now)
  return { ...out, shown: out.boxes.map((box) => box.key) }
}

// ORCA-1628: back from its hold, Jev's bubble lost its spot again 66 to 238 ms later and flashed.
it('keeps a bubble back from its hold on the stage until its stay ends, and the lead gives way', () => {
  const back = layout(40, { off: new Map([['advisor', 0]]), back: new Map() }, 401)
  expect(back.shown).toEqual(['advisor', 'lead'])
  const taken = layout(200, back.held, 401 + 100)
  expect(taken.shown).toEqual(['advisor'])
  expect(taken.recheckIn).toBe(TEAM_SCENE_BUBBLE_BACK_MS - 100)
  const ended = layout(200, taken.held, 401 + TEAM_SCENE_BUBBLE_BACK_MS)
  expect(ended.shown).toEqual(['lead'])
  // Off again, it waits out a full hold once its room comes back.
  const room = layout(40, ended.held, 401 + TEAM_SCENE_BUBBLE_BACK_MS + 1)
  expect(room.shown).toEqual(['lead'])
  expect(room.recheckIn).toBe(TEAM_SCENE_BUBBLE_HOLD_MS)
})

it('lets a bubble that never yielded give its spot up at once', () => {
  const shown = layout(40, { off: new Map(), back: new Map() }, 0)
  expect(shown.shown).toEqual(['advisor', 'lead'])
  expect(layout(200, shown.held, 1).shown).toEqual(['lead'])
})
