import { describe, expect, it } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../team-panel-model-types'
import { office3dStandBeside, teamOffice3dLayoutOf } from './team-office3d-layout'
import { office3dMemberAt } from './team-office3d-members'
import { office3dTraffic, office3dTrafficRead } from './team-office3d-traffic'
import { office3dWalkerAt } from './team-office3d-walkers'
import type { TeamSceneFloor } from './team-scene-floors'
import type { TeamSceneInput, TeamSceneMemberInput } from './team-scene-types'

// ORCA-1692: the lead welcomed a new member who was not there yet, standing in front of another.
const local: TeamHost = { kind: 'local' }
const floorOf = (keys: string[]): TeamSceneFloor => ({
  key: '',
  host: local,
  members: keys.map((paneKey) => ({ paneKey }) as unknown as TeamMemberCard),
  cap: 5,
  running: keys.length,
  reachable: true,
  lead: true,
  taken: 0,
  free: 5 - keys.length
})
const member = (key: string, over: Partial<TeamSceneMemberInput> = {}): TeamSceneMemberInput => ({
  key,
  name: key,
  characterKey: null,
  activity: 'working',
  reportId: null,
  mergedPr: null,
  site: { stage: 1, broken: false },
  ...over
})
const input = (members: TeamSceneMemberInput[]): TeamSceneInput => ({
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  members
})
const dist = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)

/** Through the lead's hold for `reason`: the member is drawn on the lead's floor, and is the one it stands by. */
function holdFor(
  reason: 'joined' | 'ciRed',
  key: string,
  before: TeamSceneMemberInput[],
  after: TeamSceneMemberInput[]
) {
  const traffic = office3dTraffic()
  office3dTrafficRead(
    traffic,
    teamOffice3dLayoutOf([floorOf(before.map((m) => m.key))], { leadAdvisor: false }),
    input(before),
    0,
    'normal'
  )
  const layout = teamOffice3dLayoutOf([floorOf(after.map((m) => m.key))], { leadAdvisor: false })
  office3dTrafficRead(traffic, layout, input(after), 10, 'normal')
  const hold = traffic.lead!.steps.find((s) => s.kind === 'hold' && s.note?.reason === reason)
  expect(hold, reason).toBeDefined()
  const checks: { t: number; seen: boolean; sameFloor: boolean; near: number; nearest: string }[] =
    []
  for (let t = hold!.start; t < hold!.start + hold!.dur; t += 0.25) {
    const lead = office3dWalkerAt(traffic.lead!, t)
    const them = office3dMemberAt(traffic.members.get(key)!, t)
    const others = after
      .map((m) => ({ key: m.key, at: office3dMemberAt(traffic.members.get(m.key)!, t) }))
      .filter((o) => o.at.pose !== 'gone' && o.at.floor === lead.floor)
      .sort((x, y) => dist(x.at.at, lead.at) - dist(y.at.at, lead.at))
    checks.push({
      t,
      seen: them.pose !== 'gone',
      sameFloor: them.floor === lead.floor,
      near: dist(them.at, lead.at),
      nearest: others[0]?.key ?? ''
    })
  }
  return checks
}

describe("the 3D Office lead's visit", () => {
  const team = [member('a'), member('b')]
  it('welcomes a new member only once it is on the floor, beside it and not in front of another', () => {
    for (const c of holdFor('joined', 'n', team, [...team, member('n')])) {
      expect(c, `${c.t}`).toMatchObject({ seen: true, sameFloor: true, nearest: 'n' })
      expect(c.near, `${c.t}`).toBeLessThan(1.6)
    }
  })
  it('talks about a red CI with that member, beside it', () => {
    const red = [member('a'), member('b', { ci: 'failure' })]
    for (const c of holdFor('ciRed', 'b', team, red)) {
      expect(c, `${c.t}`).toMatchObject({ seen: true, sameFloor: true, nearest: 'b' })
      expect(c.near, `${c.t}`).toBeLessThan(1.6)
    }
  })
  it('stands on the free side of the member it visits, never in front of a neighbour', () => {
    const seats = teamOffice3dLayoutOf([floorOf(['a', 'b', 'n'])], {
      leadAdvisor: false
    }).floors.find((f) => f.lead)!.seats
    const [a, b, n] = seats
    // Last in the row: its left is b's, so it stands right; the first's left is the side wall.
    expect(office3dStandBeside(n!, seats)[0]).toBeGreaterThan(n!.x)
    expect(office3dStandBeside(a!, seats)[0]).toBeGreaterThan(a!.x)
    // Between two members it keeps the left, as before.
    expect(office3dStandBeside(b!, seats)[0]).toBeLessThan(b!.x)
  })
})
