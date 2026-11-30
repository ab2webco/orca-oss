import { describe, expect, it } from 'vitest'
import {
  SCENE3D_STEWARD_TELL,
  SCENE3D_STEWARD_WALK,
  scene3dStewardAt,
  scene3dStewardNote,
  scene3dStewardRead,
  scene3dStewardVisits
} from './team-scene3d-steward'
import type { TeamSceneInput, TeamSceneMemberInput, TeamSceneStewardMove } from './team-scene-types'

const lead = { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' } as const
const member = (key: string, steward?: TeamSceneStewardMove): TeamSceneMemberInput => ({
  key,
  name: key,
  characterKey: null,
  activity: 'working',
  reportId: null,
  mergedPr: null,
  site: { stage: 0, broken: false },
  ...(steward ? { steward } : {})
})
const team = (...members: TeamSceneMemberInput[]): TeamSceneInput => ({
  lead,
  advisor: null,
  members
})
const raise = (at: number): TeamSceneStewardMove => ({
  at,
  lift: 'raise',
  to: 'Opus 5.5 · high',
  moment: 'edit'
})
const VISIT = 2 * SCENE3D_STEWARD_WALK + SCENE3D_STEWARD_TELL

describe('the Orca steward in the 3D scenes (ORCA-1386)', () => {
  it('visits a member whose model moved between two reads: in, says why, out', () => {
    const state = scene3dStewardVisits()
    scene3dStewardRead(state, team(member('a'), member('b')), 10)
    scene3dStewardRead(state, team(member('a'), member('b', raise(1))), 20)
    expect(scene3dStewardAt(state, 19.9)).toBeNull()
    expect(scene3dStewardAt(state, 20)).toMatchObject({ stage: 'in', reach: 0 })
    const told = scene3dStewardAt(state, 20 + SCENE3D_STEWARD_WALK + 1)
    expect(told).toMatchObject({ stage: 'tell', reach: 1, visit: { key: 'b', move: raise(1) } })
    expect(scene3dStewardAt(state, 20 + VISIT - 0.01)?.stage).toBe('out')
    expect(scene3dStewardAt(state, 20 + VISIT)).toBeNull()
  })

  it('queues none on opening, for a member that just joined, or when nothing moved', () => {
    const state = scene3dStewardVisits()
    scene3dStewardRead(state, team(member('a', raise(1))), 10)
    scene3dStewardRead(state, team(member('a', raise(1)), member('b', raise(2))), 20)
    scene3dStewardRead(state, team(member('a', raise(1)), member('b', raise(2))), 30)
    expect(state.visits).toEqual([])
  })

  it('lets a visit under way finish, then the next starts; a rebuilt read keeps both', () => {
    const state = scene3dStewardVisits()
    scene3dStewardRead(state, team(member('a'), member('b')), 0)
    scene3dStewardRead(state, team(member('a', raise(1)), member('b')), 10)
    const moved = team(member('a', raise(1)), member('b', raise(2)))
    scene3dStewardRead(state, moved, 12)
    scene3dStewardRead(state, moved, 13)
    expect(state.visits.map((v) => [v.key, v.start])).toEqual([
      ['a', 10],
      ['b', 10 + VISIT]
    ])
  })

  it('keeps only the newest few waiting, timed one after another', () => {
    const state = scene3dStewardVisits()
    const keys = ['a', 'b', 'c', 'd', 'e']
    scene3dStewardRead(state, team(...keys.map((k) => member(k))), 0)
    scene3dStewardRead(state, team(...keys.map((k, i) => member(k, raise(i + 1)))), 10)
    expect(state.visits.map((v) => [v.key, Number(v.start.toFixed(3))])).toEqual([
      ['c', 10],
      ['d', Number((10 + VISIT).toFixed(3))],
      ['e', Number((10 + 2 * VISIT).toFixed(3))]
    ])
  })

  it('visits a move the panel saw before a 3D scene opened, while it is still news', () => {
    const fresh = scene3dStewardVisits()
    scene3dStewardNote(fresh, team(member('a')), 10)
    scene3dStewardNote(fresh, team(member('a', raise(1))), 20)
    scene3dStewardRead(fresh, team(member('a', raise(1))), 25)
    expect(scene3dStewardAt(fresh, 25 + SCENE3D_STEWARD_WALK + 1)?.visit.key).toBe('a')
    scene3dStewardRead(fresh, team(member('a', raise(1))), 27)
    expect(fresh.visits).toHaveLength(1)
    const stale = scene3dStewardVisits()
    scene3dStewardNote(stale, team(member('a')), 10)
    scene3dStewardNote(stale, team(member('a', raise(1))), 20)
    scene3dStewardRead(stale, team(member('a', raise(1))), 51)
    expect(stale.visits).toEqual([])
  })
})
