import { describe, expect, it } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../team-panel-model-types'
import { teamOffice3dLayoutOf } from './team-office3d-layout'
import { office3dTraffic, office3dTrafficRead, type Office3dTraffic } from './team-office3d-traffic'
import { office3dWalkerAt } from './team-office3d-walkers'
import type { TeamSceneFloor } from './team-scene-floors'
import type { TeamSceneInput, TeamSceneMemberInput } from './team-scene-types'

// ORCA-1692 delta review R1: the steward right of one desk and the lead left of the next stood
// 0.21 apart, both talking, for 4 s.
const local: TeamHost = { kind: 'local' }
const keys = ['a', 'b', 'c', 'd', 'e']
const layout = teamOffice3dLayoutOf(
  [
    {
      key: '',
      host: local,
      members: keys.map((paneKey) => ({ paneKey }) as unknown as TeamMemberCard),
      cap: 5,
      running: 5,
      reachable: true,
      lead: true,
      taken: 0,
      free: 0
    } satisfies TeamSceneFloor
  ],
  { leadAdvisor: false, steward: true }
)
const move = { at: 1, lift: 'raise' as const, to: 'Opus 5.5 · high', moment: 'editing' }
const team = (red: string[], moved: string[]): TeamSceneInput => ({
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  steward: true,
  members: keys.map(
    (key): TeamSceneMemberInput => ({
      key,
      name: key,
      characterKey: null,
      activity: 'working',
      reportId: null,
      mergedPr: null,
      site: { stage: 1, broken: false },
      ...(red.includes(key) ? { ci: 'failure' as const } : {}),
      ...(moved.includes(key) ? { steward: move } : {})
    })
  )
})

/** The closest the two stand while both talk, sampled every 50 ms. */
function closestTalking(traffic: Office3dTraffic, from: number, to: number): number {
  let closest = Infinity
  for (let t = from; t < to; t += 0.05) {
    const lead = office3dWalkerAt(traffic.lead!, t)
    const steward = office3dWalkerAt(traffic.steward!, t)
    if (
      lead.pose === 'talk' &&
      steward.pose === 'talk' &&
      Math.round(lead.floor) === Math.round(steward.floor)
    ) {
      closest = Math.min(
        closest,
        Math.hypot(lead.at[0] - steward.at[0], lead.at[1] - steward.at[1])
      )
    }
  }
  return closest
}

describe('the 3D Office lead and steward visiting neighbouring desks', () => {
  it('the sequence measured: the steward moves a at 10, b goes red at 14', () => {
    const traffic = office3dTraffic()
    office3dTrafficRead(traffic, layout, team([], []), 0, 'normal')
    office3dTrafficRead(traffic, layout, team([], ['a']), 10, 'normal')
    office3dTrafficRead(traffic, layout, team(['b'], ['a']), 14, 'normal')
    const talksTo = (round: Office3dTraffic['lead']) =>
      round!.steps.flatMap((s) => (s.kind === 'hold' && s.note ? [s.note.key] : []))
    expect(talksTo(traffic.steward)).toEqual(['a'])
    expect(talksTo(traffic.lead)).toEqual(['b'])
    expect(closestTalking(traffic, 0, 120)).toBeGreaterThan(1.2)
  })

  for (let i = 0; i + 1 < keys.length; i++) {
    const [left, right] = [keys[i]!, keys[i + 1]!]
    for (const [first, label] of [
      ['steward', `the steward at ${left}, then the lead at ${right}`],
      ['lead', `the lead at ${right}, then the steward at ${left}`]
    ] as const) {
      it(`${label}: never in one another`, () => {
        const traffic = office3dTraffic()
        office3dTrafficRead(traffic, layout, team([], []), 0, 'normal')
        const one = first === 'steward' ? team([], [left]) : team([right], [])
        office3dTrafficRead(traffic, layout, one, 10, 'normal')
        office3dTrafficRead(traffic, layout, team([right], [left]), 11, 'normal')
        expect(closestTalking(traffic, 0, 150)).toBeGreaterThan(1.2)
      })
    }
  }

  // Review C1: the lead's talk at b waits behind its talk at c; a steward move for a lands inside it.
  for (let at = 12; at <= 40; at += 2) {
    it(`the lead's talk at b delayed, the steward moving a at ${at}: never in one another`, () => {
      const traffic = office3dTraffic()
      office3dTrafficRead(traffic, layout, team([], []), 0, 'normal')
      office3dTrafficRead(traffic, layout, team(['c'], []), 10, 'normal')
      office3dTrafficRead(traffic, layout, team(['c', 'b'], []), 11, 'normal')
      office3dTrafficRead(traffic, layout, team(['c', 'b'], ['a']), at, 'normal')
      expect(closestTalking(traffic, 0, 200)).toBeGreaterThan(1.2)
    })
  }
})
