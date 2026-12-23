import { describe, expect, it } from 'vitest'
import { office3dCabUnbook } from './team-office3d-cab-unbook'
import { bookOffice3dCab, office3dCab, office3dCabFloorAt } from './team-office3d-elevator'
import { office3dQueued, office3dQueueTrial, type Office3dQueue } from './team-office3d-planner'
import type { TeamHost, TeamMemberCard } from '../team-panel-model-types'
import { OFFICE3D_CALL_PANEL, teamOffice3dLayoutOf } from './team-office3d-layout'
import { office3dStewardDue } from './team-office3d-steward-traffic'
import { office3dTraffic, office3dTrafficRead } from './team-office3d-traffic'
import type { Office3dStep } from './team-office3d-trip'
import type { Office3dRound } from './team-office3d-walkers'
import type { TeamSceneFloor } from './team-scene-floors'
import type { TeamSceneInput } from './team-scene-types'

// ORCA-1692 review F4, F5: a trial trip given back after a clash gives back all it booked.
describe('a 3D Office trial trip given back after a clash', () => {
  it('gives back its places in the call-panel lines, so the next in line presses the panel', () => {
    const queue: Office3dQueue = new Map()
    expect(office3dQueued(queue)(2, 9)).toBe(0)
    const trial = office3dQueueTrial(queue)
    expect(trial.queued(0, 10)).toBe(0)
    expect(trial.queued(2, 10)).toBe(1)
    trial.giveBack()
    expect(office3dQueued(queue)(0, 11)).toBe(0)
    expect(office3dQueued(queue)(2, 11)).toBe(1)
  })

  it('gives back the empty run that fetched the cab, so the re-plan starts from where it rests', () => {
    const cab = office3dCab(0)
    const booked = bookOffice3dCab(cab, 2, 0, 10)
    expect(cab.rides.map((r) => [r.from, r.to, r.riders ?? 0])).toEqual([
      [0, 2, 0],
      [2, 0, 1]
    ])
    office3dCabUnbook(cab, [
      { kind: 'ride', start: booked.depart, dur: booked.arrive - booked.depart }
    ])
    expect(cab.rides).toEqual([])
    const again = bookOffice3dCab(cab, 2, 0, 30)
    expect(office3dCabFloorAt(cab, 25)).toBe(0)
    expect(cab.rides[0]).toMatchObject({ from: 0, to: 2 })
    expect(cab.rides[0]!.start).toBeGreaterThanOrEqual(30 - 1e-6)
    expect(again.arrive).toBeGreaterThan(30)
  })
})

// Review F5: deleting either loop's giveBack left every 3D test green. A talk staged where the
// trial trip would talk forces the re-plan; the re-planned trip then presses the call panel itself
// rather than standing second behind its own trial's place.
const host = (name: string): TeamHost =>
  name ? { kind: 'remote', name, environmentId: `env-${name}`, reachable: true } : { kind: 'local' }
const floor = (key: string, keys: string[]): TeamSceneFloor => ({
  key,
  host: host(key),
  members: keys.map((paneKey) => ({ paneKey }) as unknown as TeamMemberCard),
  cap: 5,
  running: keys.length,
  reachable: true,
  lead: key === '',
  taken: 0,
  free: 5 - keys.length
})
const layout = teamOffice3dLayoutOf([floor('', ['a']), floor('m2', ['b', 'c'])], {
  leadAdvisor: false,
  steward: true
})
const move = { at: 1, lift: 'raise' as const, to: 'Opus', moment: 'editing' }
const team = (red: string[]): TeamSceneInput => ({
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  steward: true,
  members: ['a', 'b', 'c'].map((key) => ({
    key,
    name: key,
    characterKey: null,
    activity: 'working' as const,
    reportId: null,
    mergedPr: null,
    site: { stage: 1, broken: false },
    ...(red.includes(key) ? { ci: 'failure' as const } : {})
  }))
})
type Hold = Extract<Office3dStep, { kind: 'hold' }>
const talkOf = (round: Office3dRound | null): Hold =>
  round!.steps.find((s): s is Hold => s.kind === 'hold' && s.note !== undefined)!
/** A talk a step aside from `talk`, from a second before it starts to a second after. */
const besideOf = (talk: Hold, key: string): Omit<Office3dRound, 'cab'> => ({
  steps: [
    {
      ...talk,
      at: [talk.at[0] + 0.5, talk.at[1]],
      start: talk.start - 1,
      dur: 2,
      note: { key, reason: 'ciRed' }
    }
  ],
  total: Infinity
})
/** The pose it takes at the call panel before its first ride. */
const pressOf = (round: Office3dRound | null): string | undefined =>
  round!.steps.find((s): s is Hold => s.kind === 'hold' && s.face === OFFICE3D_CALL_PANEL)?.pose

describe('a 3D Office trip laid out anew after a clash', () => {
  it("the lead's gives back its trial's place in line", () => {
    const read = (staged: Hold | null) => {
      const traffic = office3dTraffic()
      office3dTrafficRead(traffic, layout, team([]), 0, 'fast')
      if (staged) {
        traffic.steward = { ...besideOf(staged, 'b'), cab: traffic.cab! }
      }
      office3dTrafficRead(traffic, layout, team(['c']), 10, 'fast')
      return traffic
    }
    const alone = talkOf(read(null).lead)
    const traffic = read(alone)
    expect(talkOf(traffic.lead).start).toBeGreaterThan(alone.start + 1)
    expect(pressOf(traffic.lead)).toBe('call')
  })

  it("the steward's gives back its trial's place in line", () => {
    const due = (staged: Hold | null) => {
      const traffic = office3dTraffic()
      office3dTrafficRead(traffic, layout, team([]), 0, 'fast')
      if (staged) {
        traffic.lead = { ...besideOf(staged, 'c'), cab: traffic.cab! }
      }
      traffic.stewardWaiting = [{ key: 'b', move }]
      office3dStewardDue(traffic, layout, 10, 'fast')
      return traffic
    }
    const alone = talkOf(due(null).steward)
    const traffic = due(alone)
    expect(talkOf(traffic.steward).start).toBeGreaterThan(alone.start + 1)
    expect(pressOf(traffic.steward)).toBe('call')
  })
})
