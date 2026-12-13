import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import {
  office3dStandBehind,
  teamOffice3dLayoutOf
} from '../../../../shared/team-scene/team-office3d-layout'
import {
  SCENE3D_STEWARD_TELL,
  SCENE3D_STEWARD_WALK,
  scene3dStewardRead,
  scene3dStewardVisits
} from '../../../../shared/team-scene/team-scene3d-steward'
import type { TeamSceneFloor } from '../../../../shared/team-scene/team-scene-floors'
import type {
  TeamSceneInput,
  TeamSceneMemberInput,
  TeamSceneStewardMove
} from '../../../../shared/team-scene/team-scene-types'
import { teamDioramaLayoutOf } from '../../../../shared/team-scene/team-diorama-layout'
import { dioramaCuesAfter, dioramaMoments, dioramaViewsOf } from './team-diorama-read'
import { dioramaStage } from './team-diorama-stage'
import { office3dSteward } from './team-office3d-cast'
import { office3dDev } from './team-office3d-dev'
import { office3dStage } from './team-office3d-stage'
import { scene3dStewardActor } from './team-scene3d-steward-actor'
import { dioramaView } from './team-diorama-view'
import { scene3dLineAnchorOf } from './Scene3dStewardLine'
import { layoutTeamSceneBubbles } from './team-scene-bubble-layout'
import {
  office3dTraffic,
  office3dTrafficRead
} from '../../../../shared/team-scene/team-office3d-traffic'

const host = (name: string): TeamHost =>
  name ? { kind: 'remote', name, environmentId: `env-${name}`, reachable: true } : { kind: 'local' }
const floor = (key: string, keys: string[], reachable = true): TeamSceneFloor => ({
  key,
  host: host(key),
  members: keys.map((paneKey) => ({ paneKey, decisions: [] }) as unknown as TeamMemberCard),
  cap: 5,
  running: keys.length,
  reachable,
  lead: key === '',
  taken: 0,
  free: 5 - keys.length
})
const member = (key: string, steward?: TeamSceneStewardMove): TeamSceneMemberInput => ({
  key,
  name: key,
  characterKey: null,
  activity: 'working',
  reportId: null,
  mergedPr: null,
  site: { stage: 1, broken: false },
  ...(steward ? { steward } : {})
})
const team = (...members: TeamSceneMemberInput[]): TeamSceneInput => ({
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  members
})
const move = (lift: 'raise' | 'lower'): TeamSceneStewardMove => ({
  at: lift === 'raise' ? 1 : 2,
  lift,
  to: 'Opus 5.5 · high',
  moment: 'edit'
})
/** Visits after `key` was moved between two reads, the second at t = 10. */
const visitsFor = (keys: string[], key: string, lift: 'raise' | 'lower' = 'raise') => {
  const visits = scene3dStewardVisits()
  scene3dStewardRead(visits, team(...keys.map((k) => member(k))), 0)
  scene3dStewardRead(
    visits,
    team(...keys.map((k) => member(k, k === key ? move(lift) : undefined))),
    10
  )
  return visits
}
const TELL_AT = 10 + SCENE3D_STEWARD_WALK + SCENE3D_STEWARD_TELL / 2

vi.stubGlobal('window', { devicePixelRatio: 1 })

describe('the Orca steward on a 3D stage (ORCA-1386)', () => {
  it('walks from its path start to the shoulder, faces the member, then walks back out', () => {
    const figure = office3dDev('steward', 'steward')
    const place = {
      path: [
        [0, 4],
        [2, 4],
        [2, 3]
      ] as const,
      face: [3, 2] as const,
      y: 9,
      scale: 1
    }
    const actor = scene3dStewardActor(figure, visitsFor(['a'], 'a'), () => place, null)
    actor.tick(9)
    expect(figure.g.visible).toBe(false)
    actor.tick(10)
    expect([figure.g.position.x, figure.g.position.z]).toEqual([0, 4])
    actor.tick(TELL_AT)
    expect(figure.g.visible).toBe(true)
    expect([figure.g.position.x, figure.g.position.z]).toEqual([2, 3])
    expect(figure.baseY).toBe(9)
    expect(figure.g.rotation.y).toBeCloseTo(Math.atan2(1, -1))
    actor.tick(10 + 2 * SCENE3D_STEWARD_WALK + SCENE3D_STEWARD_TELL - 0.001)
    expect(figure.g.position.x).toBeCloseTo(0, 2)
    actor.tick(10 + 2 * SCENE3D_STEWARD_WALK + SCENE3D_STEWARD_TELL)
    expect(figure.g.visible).toBe(false)
  })

  // ORCA-1692: the owner saw a figure come out of nowhere and fade; it now keeps a post.
  it('stands at its post while the team has a steward, and walks out from it and back to it', () => {
    const figure = office3dDev('steward', 'steward')
    const visits = visitsFor(['a'], 'a')
    const post = { at: [-1, 5] as const, face: [0, 0] as const, y: 9, scale: 1 }
    const place = {
      path: [
        [-1, 5],
        [2, 4],
        [2, 3]
      ] as const,
      face: [3, 2] as const,
      y: 9,
      scale: 1,
      fromPost: true as const
    }
    const actor = scene3dStewardActor(figure, visits, () => place, post)
    const scale = figure.g.scale.x
    actor.tick(9)
    expect(figure.g.visible, 'no steward in the team').toBe(false)
    expect(actor.where()).toBe('')
    visits.last = { ...visits.last!, steward: true }
    actor.tick(9)
    expect(figure.g.visible).toBe(true)
    expect([figure.g.position.x, figure.g.position.z, figure.baseY]).toEqual([-1, 5, 9])
    expect(figure.g.rotation.y).toBeCloseTo(Math.atan2(1, -5))
    expect(actor.focus(), 'a camera follows its visits only').toBeNull()
    expect(actor.where()).toBe('post')
    actor.tick(10.2)
    expect(actor.focus()).not.toBeNull()
    expect(actor.where()).toBe('visit')
    expect(figure.g.scale.x, 'walks off its post at full size').toBeCloseTo(scale)
    actor.tick(TELL_AT)
    expect([figure.g.position.x, figure.g.position.z]).toEqual([2, 3])
    actor.tick(10 + 2 * SCENE3D_STEWARD_WALK + SCENE3D_STEWARD_TELL + 1)
    expect(figure.g.visible).toBe(true)
    expect([figure.g.position.x, figure.g.position.z]).toEqual([-1, 5])
  })

  it('raises its free arm for a raise and lowers it for a lower, and says why only meanwhile', () => {
    const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100)
    camera.position.set(0, 5, 30)
    camera.updateMatrixWorld(true)
    const size = { width: 400, height: 300 }
    const arms = (lift: 'raise' | 'lower') => {
      const figure = office3dDev('steward', 'steward')
      const place = {
        path: [
          [-2, 0],
          [0, 0]
        ] as const,
        face: [0, -1] as const,
        y: 0,
        scale: 1
      }
      const actor = scene3dStewardActor(figure, visitsFor(['a'], 'a', lift), () => place, null)
      actor.tick(10.5)
      expect(actor.says(camera, size)).toBeNull()
      actor.tick(TELL_AT)
      const said = actor.says(camera, size)
      expect(said?.move.lift).toBe(lift)
      expect(said!.x).toBeGreaterThan(180)
      expect(said!.x).toBeLessThan(220)
      // Its feet are at 225 px with this camera; the line sits over its head, above them.
      expect(said!.top).toBeGreaterThan(0)
      expect(said!.top).toBeLessThan(225 - 30)
      return figure.arms[1]!.rotation.z
    }
    expect(arms('raise')).toBeGreaterThan(2)
    expect(arms('lower')).toBeLessThan(0.5)
  })

  it('in the Office, stands where the lead talks to the member, on its floor, never on an unreachable one', () => {
    const layout = teamOffice3dLayoutOf([floor('', ['a']), floor('m2', ['b'])], {
      leadAdvisor: false
    })
    const world = new THREE.Group()
    const at = (key: string, floors = layout) => {
      const actor = office3dSteward(world, floors, visitsFor(['a', 'b'], key))
      actor.tick(TELL_AT)
      const f = world.children.at(-1)!
      return f.visible ? [f.position.x, f.position.z] : null
    }
    const fi = layout.floors.findIndex((f) => f.seats.some((s) => s.key === 'b'))
    const seat = layout.floors[fi]!.seats.find((s) => s.key === 'b')!
    expect(at('b')).toEqual(office3dStandBehind(seat))
    const cut = teamOffice3dLayoutOf([floor('', ['a']), floor('m2', ['b'], false)], {
      leadAdvisor: false
    })
    expect(at('b', cut)).toBeNull()
  })

  it('in the Office, keeps its post on the lead floor and walks from it to a member there', () => {
    const layout = teamOffice3dLayoutOf([floor('', ['a']), floor('m2', ['b'])], {
      leadAdvisor: false
    })
    const lead = layout.floors.find((f) => f.lead)!
    const world = new THREE.Group()
    const visits = visitsFor(['a', 'b'], 'a')
    visits.last = { ...visits.last!, steward: true }
    office3dSteward(world, layout, visits).tick(9)
    const f = world.children.at(-1)!
    const post = [f.position.x, f.position.z]
    expect(f.visible).toBe(true)
    expect(post[0]).toBeLessThan(lead.seats[0]!.x)
    const scale = f.scale.x
    office3dSteward(world, layout, visits).tick(10.05)
    const out = world.children.at(-1)!
    expect(Math.hypot(out.position.x - post[0]!, out.position.z - post[1]!)).toBeLessThan(0.5)
    expect(out.scale.x).toBeCloseTo(scale)
  })

  it('the Office stage draws it and gives its line, only while it stands by the member', () => {
    const layout = teamOffice3dLayoutOf([floor('', ['a'])], { leadAdvisor: false })
    const fake = {
      shadowMap: { enabled: false },
      setPixelRatio: vi.fn(),
      setClearColor: vi.fn(),
      setSize: vi.fn(),
      clear: vi.fn(),
      render: vi.fn()
    } as unknown as THREE.WebGLRenderer
    const stage = office3dStage(fake, {
      width: 350,
      dark: false,
      status: { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' },
      input: team(member('a', move('raise'))),
      layout,
      pace: 'normal',
      steward: visitsFor(['a'], 'a'),
      words: { thisMachine: 'This Mac', offline: 'Offline' }
    })
    stage.draw(9)
    expect(stage.steward()).toBeNull()
    stage.draw(TELL_AT)
    const said = stage.steward()
    expect(said?.move).toEqual(move('raise'))
    expect(said!.x).toBeGreaterThanOrEqual(0)
    expect(said!.x).toBeLessThanOrEqual(350)
    expect(said!.top).toBeGreaterThanOrEqual(0)
    expect(said!.top).toBeLessThanOrEqual(stage.height)
  })

  // Measured on m1: in the 220 px panel's 176 px Office (the lobby, then this machine's floor with
  // the lead and its members) the told steward's head sat at ndc y 1.01, and every frame dropped
  // its line though the steward stood in frame. Desk a reproduces that exact head.
  it('at the 220 px panel, says its line under its feet while its head is past the top', () => {
    const keys = ['a', 'b', 'c', 'd']
    const layout = teamOffice3dLayoutOf([floor('', keys)], {
      leadAdvisor: false
    })
    const fake = {
      shadowMap: { enabled: false },
      setPixelRatio: vi.fn(),
      setClearColor: vi.fn(),
      setSize: vi.fn(),
      clear: vi.fn(),
      render: (_s: unknown, camera: THREE.Camera) => camera.updateMatrixWorld()
    } as unknown as THREE.WebGLRenderer
    for (const key of keys) {
      const input = team(...keys.map((k) => member(k, k === key ? move('raise') : undefined)))
      const traffic = office3dTraffic()
      office3dTrafficRead(traffic, layout, input, 10, 'normal')
      const stage = office3dStage(fake, {
        width: 220,
        height: 176,
        dark: false,
        status: { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' },
        input,
        layout,
        pace: 'normal',
        view: dioramaView(),
        traffic,
        steward: visitsFor(keys, key),
        words: { thisMachine: 'This Mac', offline: 'Offline' }
      })
      stage.draw(TELL_AT)
      const said = stage.steward()
      expect(said, key).not.toBeNull()
      expect(said!.feet).toBeGreaterThanOrEqual(0)
      expect(said!.feet).toBeLessThanOrEqual(176)
      const anchor = scene3dLineAnchorOf(said!)
      const bubble = { key: 'steward', anchor, width: 170, height: 58, yields: true }
      expect(layoutTeamSceneBubbles([bubble], { width: 220, height: 176 }), key).toHaveLength(1)
    }
  })

  // Measured on m1 at the default panel (~880 px): following the lead, the camera left the told
  // steward off the bottom; while a visit is under way it follows the steward instead.
  it('keeps the visit in frame at the min, default and max panel widths', () => {
    const keys = ['a', 'b', 'c', 'd']
    const layout = teamOffice3dLayoutOf([floor('', keys)], { leadAdvisor: false })
    let drawn: { scene: THREE.Scene; camera: THREE.Camera } | null = null
    const fake = {
      shadowMap: { enabled: false },
      setPixelRatio: vi.fn(),
      setClearColor: vi.fn(),
      setSize: vi.fn(),
      clear: vi.fn(),
      render: (scene: THREE.Scene, camera: THREE.Camera) => {
        camera.updateMatrixWorld()
        drawn = { scene, camera }
      }
    } as unknown as THREE.WebGLRenderer
    for (const width of [220, 880, 1400]) {
      for (const key of keys) {
        const input = team(...keys.map((k) => member(k, k === key ? move('raise') : undefined)))
        const traffic = office3dTraffic()
        office3dTrafficRead(traffic, layout, input, 10, 'normal')
        const stage = office3dStage(fake, {
          width,
          height: 176,
          dark: false,
          status: { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' },
          input,
          layout,
          pace: 'normal',
          view: dioramaView(),
          traffic,
          steward: visitsFor(keys, key),
          words: { thisMachine: 'This Mac', offline: 'Offline' }
        })
        for (let t = 9; t < TELL_AT; t += 1 / 30) {
          stage.draw(t)
        }
        stage.draw(TELL_AT)
        const said = stage.steward()
        const at = `${width}:${key}`
        expect(said, at).not.toBeNull()
        for (const y of [said!.top, said!.feet]) {
          expect(y, at).toBeGreaterThanOrEqual(0)
          expect(y, at).toBeLessThanOrEqual(176)
        }
        // A visible figure stands where the line's stem lands: the steward, by the member.
        const anchor = scene3dLineAnchorOf(said!)
        expect(anchor.top, at).toBeGreaterThanOrEqual(said!.top)
        expect(anchor.top, at).toBeLessThanOrEqual(said!.feet)
        const standing = drawn!.scene.children
          .flatMap((o) => o.children)
          .filter((o) => o.visible && o.parent?.visible)
          .map((o) => o.getWorldPosition(new THREE.Vector3()).project(drawn!.camera))
          .map((p) => [((p.x + 1) / 2) * width, ((1 - p.y) / 2) * 176])
        expect(
          standing.some(([x, y]) => Math.abs(x - anchor.x) < 8 && Math.abs(y - said!.feet) < 3),
          at
        ).toBe(true)
        expect(said!.top, at).toBeGreaterThanOrEqual(72)
      }
    }
  })

  // ORCA-1692, measured at the 219 px panel: by a member right of the lead it stood on the far side,
  // its line at x 207, past where a bubble's tail can reach.
  it("in Figures, stands by each member on the lead's side, its line inside the 220 px frame", () => {
    const keys = ['mario', 'luigi', 'peach', 'yoshi']
    const layout = teamDioramaLayoutOf([
      { key: '', name: '', home: true, reachable: true, members: keys, cap: null, taken: 0 }
    ])
    const fake = {
      shadowMap: { enabled: false },
      setPixelRatio: vi.fn(),
      clearDepth: vi.fn(),
      setClearColor: vi.fn(),
      setSize: vi.fn(),
      render: (_s: unknown, camera: THREE.Camera) => camera.updateMatrixWorld()
    } as unknown as THREE.WebGLRenderer
    for (const key of keys) {
      const input = {
        ...team(...keys.map((k) => member(k, k === key ? move('lower') : undefined))),
        steward: true as const
      }
      const stage = dioramaStage(fake, {
        width: 220,
        dark: true,
        status: { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' },
        input,
        layout,
        views: dioramaViewsOf(input),
        cues: dioramaCuesAfter(dioramaMoments(), input, layout, 10, false, 'normal'),
        lite: true,
        pace: 'normal',
        view: dioramaView(),
        steward: visitsFor(keys, key, 'lower')
      })
      stage.draw(TELL_AT)
      const said = stage.steward()
      expect(said, key).not.toBeNull()
      expect(said!.x, key).toBeGreaterThanOrEqual(16)
      expect(said!.x, key).toBeLessThanOrEqual(220 - 16)
    }
  })
})
