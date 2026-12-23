import { describe, expect, it } from 'vitest'
import { teamSceneActors } from './team-scene-actors'
import {
  applyTeamSceneInput,
  createTeamSceneWorld,
  drainTeamSceneEffects,
  settleTeamScene,
  stepTeamScene,
  type TeamSceneWorld
} from './team-scene-director'
import { TEAM_STEWARD_NAME } from '../team-panel-steward'
import { drainTeamSceneBoarded } from './team-scene-elevator'
import { STEWARD_POST, stewardSaysOf } from './team-scene-steward-visit'
import type {
  TeamSceneActor,
  TeamSceneEffect,
  TeamSceneInput,
  TeamSceneMemberInput,
  TeamSceneStewardMove
} from './team-scene-types'

// ORCA-1242: the Orca steward visits a member when it raises or lowers its model, and says why.
const DT = 1 / 30
const OFFICE = { rowSize: 5, workSeated: true, firstX: 0.16, rowGrows: true }
const raise: TeamSceneStewardMove = { at: 1, lift: 'raise', to: 'Opus 5.5 · high', moment: 'edit' }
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
const input = (members: TeamSceneMemberInput[], extra: Partial<TeamSceneInput> = {}) => ({
  lead: { key: 'lead', name: 'Alfred', characterKey: null, activity: 'resting' as const },
  advisor: null,
  members,
  ...extra
})
const stewardOf = (world: TeamSceneWorld): TeamSceneActor | undefined =>
  teamSceneActors(world).find((a) => a.role === 'steward')

// Why within a half figure: the stage keeps a body's x that far inside its edge at a narrow width.
const atPost = (world: TeamSceneWorld, width: number): boolean => {
  const one = stewardOf(world)
  return (
    one !== undefined &&
    Math.abs(one.x - STEWARD_POST.x) * width <= 19 &&
    Math.abs(one.depth - STEWARD_POST.depth) < 0.03
  )
}

function run(world: TeamSceneWorld, seconds: number, width: number, until?: () => boolean) {
  const effects: TeamSceneEffect[] = []
  for (let t = 0; t < seconds && !until?.(); t += DT) {
    stepTeamScene(world, DT, { width })
    effects.push(...drainTeamSceneEffects(world))
  }
  return effects
}

type Layout = Parameters<typeof applyTeamSceneInput>[2]

function moved(members: TeamSceneMemberInput[], extra = {}, layout: Layout = OFFICE) {
  const world = createTeamSceneWorld()
  const before = members.map((m) => member(m.key))
  applyTeamSceneInput(world, input(before, extra), layout)
  run(world, 1, 640)
  applyTeamSceneInput(world, input(members, extra), layout)
  return world
}

describe('the Orca steward in the scene', () => {
  it('is not on stage in a team with no steward', () => {
    const world = moved([member('a'), member('b')])
    expect(stewardOf(world)).toBeUndefined()
    expect(stewardSaysOf(world)).toBeNull()
  })

  // ORCA-1692: the owner saw a figure pop out of nowhere, say a line and puff away.
  it('stands named at its post while the team has a steward, and leaves with it', () => {
    const world = moved([member('a'), member('b')], { steward: true })
    run(world, 1, 640)
    expect(stewardOf(world)).toMatchObject({
      ...STEWARD_POST,
      name: TEAM_STEWARD_NAME,
      pose: 'give'
    })
    applyTeamSceneInput(world, input([member('a'), member('b')]), OFFICE)
    expect(stewardOf(world)).toBeUndefined()
  })

  for (const width of [220, 640]) {
    it(`walks from its post to the member, raises with its move, then walks back, at ${width} px`, () => {
      const world = moved([member('a'), member('b', raise), member('c')], { steward: true })
      const out = run(world, 8, width, () => stewardSaysOf(world) !== null)
      const steward = stewardOf(world)!
      const desk = world.bodies.get('b')!.home.x
      expect(Math.abs(steward.x - desk) * width).toBeLessThan(0.1 * width + 2)
      expect(steward).toMatchObject({ pose: 'raise', gesture: 'raised', name: TEAM_STEWARD_NAME })
      expect(stewardSaysOf(world)).toEqual({ key: 'b', move: raise })
      const back = run(world, 12, width, () => world.stewardVisit.stage === 'post')
      expect(world.stewardVisit.stage).toBe('post')
      expect(atPost(world, width), JSON.stringify(stewardOf(world))).toBe(true)
      // Back at its post it is busy with its paper, never idle in a passage (owner, ORCA-1692).
      expect(stewardOf(world)?.pose).toBe('give')
      expect(stewardSaysOf(world)).toBeNull()
      expect([...out, ...back]).not.toContainEqual(expect.objectContaining({ key: 'steward' }))
    })
  }

  // Why: from the back aisle the member hid it wherever the row was tight.
  for (const layout of [undefined, OFFICE]) {
    it(`stands in front of the member, half a body aside, in a narrow row, ${layout ? 'seated' : 'standing'}`, () => {
      const world = moved(
        [member('a', raise), member('b'), member('c'), member('d')],
        { steward: true },
        layout
      )
      run(world, 8, 220, () => stewardSaysOf(world) !== null)
      const [steward, seat] = [stewardOf(world)!, world.bodies.get('a')!.home]
      const clear = steward.depth > seat.depth && Math.abs(steward.x - seat.x) * 220 >= 12
      expect(clear, `${steward.x}@${steward.depth} by ${seat.x}@${seat.depth}`).toBe(true)
    })
  }

  it('shows a lowered pick with the lowered gesture', () => {
    const world = moved([member('a', { ...raise, lift: 'lower', to: 'Haiku 5.5 · low' })], {
      steward: true
    })
    run(world, 8, 640, () => stewardSaysOf(world) !== null)
    expect(stewardOf(world)?.gesture).toBe('lowered')
  })

  it('visits each member it moved in one poll, one after the other', () => {
    const world = moved([member('a', raise), member('b', { ...raise, at: 2 })], { steward: true })
    const told: string[] = []
    run(world, 20, 640, () => {
      const says = stewardSaysOf(world)?.key
      if (says && told.at(-1) !== says) {
        told.push(says)
      }
      return false
    })
    expect(told).toEqual(['a', 'b'])
  })

  it('tells a member on the lead floor once back, when called to another floor before telling it', () => {
    const members = [member('a'), member('b', raise)]
    const world = moved(members, { steward: true })
    run(world, 0.2, 640)
    applyTeamSceneInput(world, input(members, { steward: true, stewardLeaves: true }), OFFICE)
    run(world, 20, 640, () => stewardOf(world) === undefined)
    expect(stewardOf(world)).toBeUndefined()
    applyTeamSceneInput(world, input(members), OFFICE)
    run(world, 5, 640)
    const back = { steward: true as const, stewardEnters: true as const }
    applyTeamSceneInput(world, input(members, back), OFFICE)
    const told: string[] = []
    run(world, 30, 640, () => {
      const says = stewardSaysOf(world)?.key
      if (says && told.at(-1) !== says) {
        told.push(says)
      }
      return false
    })
    expect(told).toEqual(['b'])
  })

  it('on a floor the lead does not stand on, comes in by the elevator, tells its member and rides off', () => {
    const away = { leadless: true as const }
    const world = moved([member('a', raise)], away)
    run(world, 1, 640)
    expect(stewardOf(world)).toBeUndefined()
    const arrives = {
      ...away,
      steward: true as const,
      stewardEnters: true as const,
      stewardTells: [{ key: 'a', move: raise }]
    }
    applyTeamSceneInput(world, input([member('a', raise)], arrives), OFFICE)
    expect(stewardOf(world)!.x).toBeGreaterThan(0.95)
    run(world, 12, 640, () => stewardSaysOf(world) !== null)
    expect(stewardSaysOf(world)?.key).toBe('a')
    run(world, 20, 640, () => stewardOf(world) === undefined)
    expect(stewardOf(world)).toBeUndefined()
    expect(drainTeamSceneBoarded(world)).toEqual(['steward'])
  })

  it('walks back when the member it walks to is gone, and under reduced motion keeps its post', () => {
    const on = { steward: true as const }
    const world = moved([member('a', raise)], on)
    run(world, 0.3, 640)
    applyTeamSceneInput(world, input([], on), OFFICE)
    run(world, 8, 640, () => world.stewardVisit.stage === 'post')
    expect(atPost(world, 640)).toBe(true)
    const walking = moved([member('a', raise)], on)
    run(walking, 0.5, 640)
    expect(stewardOf(walking)!.depth).toBeGreaterThan(STEWARD_POST.depth)
    settleTeamScene(walking)
    expect(stewardOf(walking)).toMatchObject(STEWARD_POST)
    const queued = moved([member('a', raise)], on)
    settleTeamScene(queued)
    run(queued, 1, 640)
    expect(stewardOf(queued)).toMatchObject(STEWARD_POST)
    expect(stewardSaysOf(queued)).toBeNull()
  })

  // ORCA-1692 review F2 (b3dabe2): the list moved on while the lead floor drew no frames, and its
  // old moves stayed queued, told about 150 s late once the floor was drawn again.
  it("drops the lead floor's moves when the building's list moves on before it tells them", () => {
    const on = { steward: true as const }
    const members = [member('a', raise), member('b', raise)]
    const world = createTeamSceneWorld()
    applyTeamSceneInput(world, input(members, on), OFFICE)
    settleTeamScene(world)
    const tells = [
      { key: 'a', move: raise },
      { key: 'b', move: raise }
    ]
    applyTeamSceneInput(world, input(members, { ...on, stewardTells: tells }), OFFICE)
    applyTeamSceneInput(world, input(members, { ...on, stewardTells: [] }), OFFICE)
    const told: string[] = []
    run(world, 30, 640, () => {
      const says = stewardSaysOf(world)?.key
      if (says) {
        told.push(says)
      }
      return false
    })
    expect(told).toEqual([])
    expect(atPost(world, 640)).toBe(true)
  })
})
