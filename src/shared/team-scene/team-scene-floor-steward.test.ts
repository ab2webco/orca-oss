import { describe, expect, it } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../team-panel-model-types'
import { teamSceneStewardedFloorOf } from './team-scene-floor-steward'
import { teamSceneFloorInputOf, teamSceneFloorsOf } from './team-scene-floors'
import { teamSceneLegAfter, teamSceneLegCar, type TeamSceneLeg } from './team-scene-ride-legs'

// ORCA-1692: the building has one steward, as the 3D Office does; it rides to another floor's member.
const local: TeamHost = { kind: 'local' }
const gpu: TeamHost = {
  kind: 'remote',
  name: 'gpu-box',
  environmentId: 'env-gpu',
  reachable: true
}
const move = (at: number) => ({
  steps: [{ at, applied: true, lift: 'raise' }]
})
const card = (paneKey: string, host: TeamHost, at?: number) =>
  ({
    paneKey,
    host,
    ...(at === undefined ? {} : { steward: move(at) })
  }) as unknown as TeamMemberCard
const lead = {
  host: local,
  name: 'Lead',
  status: 'working',
  condition: 'working'
}
const modelOf = (members: TeamMemberCard[]) =>
  ({ lead, advisor: null, members, machines: null }) as unknown as Parameters<
    typeof teamSceneFloorInputOf
  >[0]

/** Stewards drawn on any floor, plus one riding in the car. */
const stewardsAt = (members: TeamMemberCard[], steward: TeamSceneLeg): number => {
  const floors = teamSceneFloorsOf({ lead, members, machines: null })
  const legs = {
    lead: { stage: 'home' } as const,
    advisor: { stage: 'home' } as const,
    steward
  }
  const drawn = floors.filter((f) => teamSceneFloorInputOf(modelOf(members), f, legs).steward)
  return drawn.length + (teamSceneLegCar(steward, '').rider ? 1 : 0)
}

describe('one steward across the building', () => {
  const members = [card('peach', local, 1), card('yoshi', gpu, 1)]

  it('stands only on the lead floor at rest', () => {
    const floors = teamSceneFloorsOf({ lead, members, machines: null })
    const drawn = floors.map((f) => teamSceneFloorInputOf(modelOf(members), f).steward === true)
    expect(drawn).toEqual([true, false])
  })

  it('is exactly one at every moment of a ride to a member on another floor and back', () => {
    const want = { floor: 'gpu-box', member: 'yoshi' }
    let leg: TeamSceneLeg = { stage: 'home' }
    const seen: string[] = []
    // Out, board, travel, there, then it boards back, travels, and is home again.
    const script: [typeof want | null, boolean, number][] = [
      [want, false, 0],
      [want, false, 1],
      [want, true, 2],
      [want, false, 4],
      [null, false, 5],
      [null, true, 6],
      [null, false, 8]
    ]
    expect(stewardsAt(members, leg)).toBe(1)
    for (const [w, boarded, now] of script) {
      leg = teamSceneLegAfter(leg, { want: w, now, home: '', boarded })
      seen.push(leg.stage)
      expect(stewardsAt(members, leg), leg.stage).toBe(1)
    }
    expect(seen).toEqual(['out', 'out', 'travel', 'there', 'back', 'return', 'home'])
  })

  it('rides to a member on another floor for a new move, never for its first read', () => {
    const seen = new Map<string, number | null>()
    const floorsOf = (ms: TeamMemberCard[]) =>
      teamSceneFloorsOf({ lead, members: ms, machines: null })
    expect(teamSceneStewardedFloorOf(floorsOf(members), seen)).toBeNull()
    const raised = [card('peach', local, 2), card('yoshi', gpu, 1)]
    expect(teamSceneStewardedFloorOf(floorsOf(raised), seen)).toBeNull()
    const far = [card('peach', local, 2), card('yoshi', gpu, 3)]
    expect(teamSceneStewardedFloorOf(floorsOf(far), seen)).toEqual(want('gpu-box', 'yoshi'))
  })
})

const want = (floor: string, member: string) => ({ floor, member })
