import { describe, expect, it } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../team-panel-model-types'
import {
  teamSceneStewardCallsAfter,
  teamSceneStewardedFloorsOf,
  type TeamSceneStewardCall,
  type TeamSceneStewardCalls
} from './team-scene-floor-steward'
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

  it('calls on a floor for a new move, its own included, never for a first read', () => {
    const seen = new Map<string, number | null>()
    const floorsOf = (ms: TeamMemberCard[]) =>
      teamSceneFloorsOf({ lead, members: ms, machines: null })
    expect(teamSceneStewardedFloorsOf(floorsOf(members), seen)).toEqual([])
    const raised = [card('peach', local, 2), card('yoshi', gpu, 1)]
    // Review F2: its own floor's move is a call too, told there with no ride.
    const own = teamSceneStewardedFloorsOf(floorsOf(raised), seen)
    expect(own.map((c) => [c.floor, whoOf(c)])).toEqual([['', 'peach']])
    const far = [card('peach', local, 2), card('yoshi', gpu, 3)]
    const moved = teamSceneStewardedFloorsOf(floorsOf(far), seen)
    expect(moved.map((c) => [c.floor, whoOf(c)])).toEqual([['gpu-box', 'yoshi']])
  })
})

const whoOf = (call: TeamSceneStewardCall | null): string =>
  call?.tells.map((t) => t.member).join('+') ?? ''

// Review F3: only the last guest floor moved in a read was kept, and a move during a ride was lost.
describe("the steward's calls to other floors in the building", () => {
  const remote = (name: string): TeamHost => ({
    kind: 'remote',
    name,
    environmentId: `env-${name}`,
    reachable: true
  })
  const hosts = ['h1', 'h2', 'h3', 'h4', 'h5'].map(remote)
  const team = (moves: Record<string, number>, on = hosts) =>
    teamSceneFloorsOf({
      lead,
      members: [
        card('peach', local, 1),
        ...on.map((h, i) => card(`m${i + 1}`, h, moves[`m${i + 1}`] ?? 1))
      ],
      machines: null
    })
  /** Reads `floors`, then lets each ride run out and come home, as the building does. */
  const rides = (reads: { floors: ReturnType<typeof team>; during?: boolean }[]) => {
    const seen = new Map<string, number | null>()
    let calls: TeamSceneStewardCalls = { ride: null, waiting: [] }
    const out: string[] = []
    let floors = reads[0]!.floors
    for (const read of reads) {
      floors = read.floors
      const moved = teamSceneStewardedFloorsOf(floors, seen)
      calls = teamSceneStewardCallsAfter(calls, moved, floors, !read.during)
      if (calls.ride && !read.during) {
        out.push(whoOf(calls.ride))
        calls = { ...calls, ride: null }
        calls = teamSceneStewardCallsAfter(calls, [], floors, true)
        while (calls.ride) {
          out.push(whoOf(calls.ride))
          calls = teamSceneStewardCallsAfter({ ...calls, ride: null }, [], floors, true)
        }
      }
    }
    return { out, calls }
  }

  it('rides to every guest floor moved in one read, oldest move first, one at a time', () => {
    const seen = new Map<string, number | null>()
    teamSceneStewardedFloorsOf(team({}), seen)
    const moved = teamSceneStewardedFloorsOf(team({ m1: 5, m2: 3 }), seen)
    expect(moved.map(whoOf)).toEqual(['m2', 'm1'])
    const first = teamSceneStewardCallsAfter({ ride: null, waiting: [] }, moved, team({}), true)
    expect(whoOf(first.ride)).toBe('m2')
    expect(first.waiting.map(whoOf)).toEqual(['m1'])
    const away = teamSceneStewardCallsAfter({ ...first, ride: null }, [], team({}), false)
    expect(away.ride).toBeNull()
    const back = teamSceneStewardCallsAfter(away, [], team({}), true)
    expect(whoOf(back.ride)).toBe('m1')
  })

  it('rides after the ride under way to a member moved during it', () => {
    const seen = new Map<string, number | null>()
    teamSceneStewardedFloorsOf(team({}), seen)
    const out = teamSceneStewardCallsAfter(
      { ride: null, waiting: [] },
      teamSceneStewardedFloorsOf(team({ m1: 2 }), seen),
      team({}),
      true
    )
    const during = teamSceneStewardCallsAfter(
      out,
      teamSceneStewardedFloorsOf(team({ m1: 2, m3: 3 }), seen),
      team({}),
      false
    )
    expect(whoOf(during.ride)).toBe('m1')
    expect(during.waiting.map(whoOf)).toEqual(['m3'])
    const next = teamSceneStewardCallsAfter({ ...during, ride: null }, [], team({}), true)
    expect(whoOf(next.ride)).toBe('m3')
  })

  it('keeps three waiting, drops the oldest, and never replays one dropped or gone', () => {
    const quiet = team({})
    const busy = team({ m1: 2 })
    const moved = team({ m1: 2, m2: 3, m3: 4, m4: 5, m5: 6 })
    const { out, calls } = rides([
      { floors: quiet },
      { floors: busy },
      { floors: busy, during: true },
      { floors: moved, during: true },
      { floors: moved },
      { floors: moved },
      { floors: moved }
    ])
    expect(out).toEqual(['m1', 'm3', 'm4', 'm5'])
    expect(calls).toEqual({ ride: null, waiting: [] })
    const left = team({ m1: 2, m2: 3 }, hosts.slice(0, 1))
    const gone = rides([
      { floors: quiet },
      { floors: team({ m1: 2, m2: 3 }), during: true },
      { floors: left },
      { floors: left },
      { floors: team({ m1: 2, m2: 3 }) }
    ])
    expect(gone.out).toEqual(['m1'])
  })
})
