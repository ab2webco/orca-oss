import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import {
  teamOffice3dLayoutOf,
  type Office3dLayout
} from '../../../../shared/team-scene/team-office3d-layout'
import {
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
import { office3dStewardActor } from './team-office3d-steward-actor'
import { office3dStage } from './team-office3d-stage'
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
/** The Office's traffic after `key` was moved between reads at t = 0 and 10, and its tell's middle. */
const officeVisit = (keys: string[], key: string, layout: Office3dLayout) => {
  const input = team(...keys.map((k) => member(k, k === key ? move('raise') : undefined)))
  const traffic = office3dTraffic()
  office3dTrafficRead(traffic, layout, team(...keys.map((k) => member(k))), 0, 'normal')
  office3dTrafficRead(traffic, layout, input, 10, 'normal')
  const tell = traffic.steward?.steps.find((s) => s.kind === 'hold' && s.note)
  return { input, traffic, at: tell ? tell.start + tell.dur / 2 : Number.NaN }
}

vi.stubGlobal('window', { devicePixelRatio: 1 })

describe('the Orca steward on a 3D stage (ORCA-1386)', () => {
  it('in the Office, sits at its desk at rest, keeps its size on the visit and tells the member there', () => {
    const layout = teamOffice3dLayoutOf([floor('', ['a']), floor('m2', ['b'])], {
      leadAdvisor: false,
      steward: true
    })
    const room = layout.floors.find((f) => f.stewardOffice)!.stewardOffice!
    const { traffic, at } = officeVisit(['a', 'b'], 'b', layout)
    const actor = office3dStewardActor(new THREE.Group(), layout, traffic)
    actor.tick(5)
    expect(actor.where()).toBe('post')
    expect([actor.figure.g.position.x, actor.figure.g.position.z]).toEqual(room.chair)
    const scale = actor.figure.g.scale.x
    actor.tick(at)
    expect(actor.where()).toBe('visit')
    expect(actor.figure.g.scale.x).toBeCloseTo(scale)
    const fi = layout.floors.findIndex((f) => f.seats.some((s) => s.key === 'b'))
    const seat = layout.floors[fi]!.seats.find((s) => s.key === 'b')!
    const p = actor.figure.g.position
    expect(Math.abs(p.x - seat.x)).toBeLessThan(1.5)
  })

  it('in the Office, plans no visit to a member on an unreachable floor', () => {
    const cut = teamOffice3dLayoutOf([floor('', ['a']), floor('m2', ['b'], false)], {
      leadAdvisor: false,
      steward: true
    })
    expect(Number.isNaN(officeVisit(['a', 'b'], 'b', cut).at)).toBe(true)
  })

  it('the Office stage draws it and gives its line, only while it stands by the member', () => {
    const layout = teamOffice3dLayoutOf([floor('', ['a'])], {
      leadAdvisor: false,
      steward: true
    })
    const { input, traffic, at } = officeVisit(['a'], 'a', layout)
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
      status: {
        attention: '#e40014',
        done: '#15803d',
        working: '#0369a1',
        risk: '#b45309'
      },
      input,
      layout,
      pace: 'normal',
      traffic,
      words: { thisMachine: 'This Mac', offline: 'Offline' }
    })
    stage.draw(9)
    expect(stage.steward()).toBeNull()
    stage.draw(at)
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
      leadAdvisor: false,
      steward: true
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
      const { input, traffic, at } = officeVisit(keys, key, layout)
      const stage = office3dStage(fake, {
        width: 220,
        height: 176,
        dark: false,
        status: {
          attention: '#e40014',
          done: '#15803d',
          working: '#0369a1',
          risk: '#b45309'
        },
        input,
        layout,
        pace: 'normal',
        view: dioramaView(),
        traffic,
        words: { thisMachine: 'This Mac', offline: 'Offline' }
      })
      stage.draw(at)
      const said = stage.steward()
      expect(said, key).not.toBeNull()
      expect(said!.feet).toBeGreaterThanOrEqual(0)
      expect(said!.feet).toBeLessThanOrEqual(176)
      const anchor = scene3dLineAnchorOf(said!)
      const bubble = {
        key: 'steward',
        anchor,
        width: 170,
        height: 58,
        yields: true
      }
      expect(layoutTeamSceneBubbles([bubble], { width: 220, height: 176 }), key).toHaveLength(1)
    }
  })

  // Measured on m1 at the default panel (~880 px): following the lead, the camera left the told
  // steward off the bottom; while a visit is under way it follows the steward instead.
  it('keeps the visit in frame at the min, default and max panel widths', () => {
    const keys = ['a', 'b', 'c', 'd']
    const layout = teamOffice3dLayoutOf([floor('', keys)], {
      leadAdvisor: false,
      steward: true
    })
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
        const { input, traffic, at: tellAt } = officeVisit(keys, key, layout)
        const stage = office3dStage(fake, {
          width,
          height: 176,
          dark: false,
          status: {
            attention: '#e40014',
            done: '#15803d',
            working: '#0369a1',
            risk: '#b45309'
          },
          input,
          layout,
          pace: 'normal',
          view: dioramaView(),
          traffic,
          words: { thisMachine: 'This Mac', offline: 'Offline' }
        })
        for (let t = 9; t < tellAt; t += 1 / 30) {
          stage.draw(t)
        }
        stage.draw(tellAt)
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
      {
        key: '',
        name: '',
        home: true,
        reachable: true,
        members: keys,
        cap: null,
        taken: 0
      }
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
        status: {
          attention: '#e40014',
          done: '#15803d',
          working: '#0369a1',
          risk: '#b45309'
        },
        input,
        layout,
        views: dioramaViewsOf(input),
        cues: dioramaCuesAfter(
          dioramaMoments(),
          input,
          layout,
          10,
          false,
          'normal',
          [],
          [],
          new Map()
        ),
        lite: true,
        pace: 'normal',
        view: dioramaView(),
        steward: visitsFor(keys, key, 'lower')
      })
      // Its trip now walks, or rows, at its own pace: every moment it speaks, its line fits.
      let spoke = 0
      for (let t = 10; t < 60; t += 0.25) {
        stage.draw(t)
        const said = stage.steward()
        if (said) {
          spoke++
          expect(said.x, `${key} ${t}`).toBeGreaterThanOrEqual(16)
          expect(said.x, `${key} ${t}`).toBeLessThanOrEqual(220 - 16)
        }
      }
      expect(spoke, key).toBeGreaterThan(0)
    }
  })

  it('in Figures, puts the steward at its post under the pointer, so its Team face lights it', () => {
    const keys = ['mario', 'luigi']
    const layout = teamDioramaLayoutOf([
      {
        key: '',
        name: '',
        home: true,
        reachable: true,
        members: keys,
        cap: null,
        taken: 0
      }
    ])
    let drawn: { scene: THREE.Scene; camera: THREE.Camera } | null = null
    const fake = {
      shadowMap: { enabled: false },
      setPixelRatio: vi.fn(),
      clearDepth: vi.fn(),
      setClearColor: vi.fn(),
      setSize: vi.fn(),
      render: (scene: THREE.Scene, camera: THREE.Camera) => {
        camera.updateMatrixWorld()
        drawn = { scene, camera }
      }
    } as unknown as THREE.WebGLRenderer
    const input = {
      ...team(...keys.map((k) => member(k))),
      steward: true as const
    }
    const visits = visitsFor(keys, 'mario')
    visits.last = { ...visits.last!, steward: true }
    const stage = dioramaStage(fake, {
      width: 880,
      dark: false,
      status: {
        attention: '#e40014',
        done: '#15803d',
        working: '#0369a1',
        risk: '#b45309'
      },
      input,
      layout,
      views: dioramaViewsOf(input),
      cues: dioramaCuesAfter(
        dioramaMoments(),
        input,
        layout,
        10,
        false,
        'normal',
        [],
        [],
        new Map()
      ),
      lite: true,
      pace: 'normal',
      view: dioramaView(),
      steward: visits
    })
    stage.draw(5)
    expect(stage.stewardWhere()).toBe('post')
    const size = { width: 880, height: stage.height }
    const hits = new Set<string | null>()
    drawn!.scene.updateMatrixWorld(true)
    for (let x = 0; x < size.width; x += 6) {
      for (let y = 0; y < size.height; y += 6) {
        hits.add(stage.pick({ x, y }, size))
      }
    }
    expect(hits.has('steward')).toBe(true)
  })

  // Owner, ORCA-1692: it grew in beside a member on another island and shrank away.
  it("in Figures, rows the island's boat to a member on another island and back, at full size", () => {
    const layout = teamDioramaLayoutOf([
      {
        key: '',
        name: '',
        home: true,
        reachable: true,
        members: ['a'],
        cap: null,
        taken: 0
      },
      {
        key: 'm2',
        name: 'm2',
        home: false,
        reachable: true,
        members: ['x'],
        cap: 2,
        taken: 0
      }
    ])
    let drawn: THREE.Scene | null = null
    const fake = {
      shadowMap: { enabled: false },
      setPixelRatio: vi.fn(),
      clearDepth: vi.fn(),
      setClearColor: vi.fn(),
      setSize: vi.fn(),
      render: (scene: THREE.Scene, camera: THREE.Camera) => {
        camera.updateMatrixWorld()
        drawn = scene
      }
    } as unknown as THREE.WebGLRenderer
    const input = {
      ...team(member('a'), member('x', move('raise'))),
      steward: true as const
    }
    const visits = visitsFor(['a', 'x'], 'x')
    visits.last = { ...visits.last!, steward: true }
    const stage = dioramaStage(fake, {
      width: 880,
      dark: false,
      status: {
        attention: '#e40014',
        done: '#15803d',
        working: '#0369a1',
        risk: '#b45309'
      },
      input,
      layout,
      views: dioramaViewsOf(input),
      cues: [],
      lite: true,
      pace: 'normal',
      view: dioramaView(),
      steward: visits
    })
    const island = layout.islands.find((i) => !i.home)!
    let scale: number | null = null
    let last: THREE.Vector3 | null = null
    let farthest = Infinity
    let spoke = false
    const legs: string[] = []
    const waters: string[] = []
    for (let t = 9; t < 70; t += 0.05) {
      stage.draw(t)
      if (stage.stewardLeg() !== legs.at(-1)) {
        legs.push(stage.stewardLeg())
      }
      waters.push(`${stage.stewardLeg()}:${stage.stewardWater()}`)
      const f = drawn!.getObjectByName('diorama-steward')!
      expect(f.visible, `${t}`).toBe(true)
      scale ??= f.scale.x
      expect(f.scale.x, `${t}`).toBeCloseTo(scale)
      if (last) {
        expect(f.position.distanceTo(last), `${t}`).toBeLessThan(0.3)
      }
      last = f.position.clone()
      const plot = island.plots[0]!
      farthest = Math.min(farthest, Math.hypot(f.position.x - plot.x, f.position.z - plot.z))
      spoke ||= stage.steward() !== null
    }
    expect(farthest).toBeLessThan(3.5)
    expect(spoke).toBe(true)
    expect(stage.stewardWhere()).toBe('post')
    // The e2e clip waits on these legs in this order, so they must all show up.
    const order = ['walk', 'board', 'row', 'tell', 'back-row', '']
    let from = legs.indexOf('')
    for (const l of order) {
      from = legs.indexOf(l, from + 1)
      expect(from, `${l} in ${legs.join(' ')}`).toBeGreaterThan(0)
    }
    expect(visits.visits[0]!.end).toBeGreaterThan(visits.visits[0]!.start + 10)
    // The clip's mid-water still waits on 'open': only mid-row, never at a berth.
    expect(waters).toContain('row:open')
    expect(
      waters.filter((w) => w.endsWith(':open') && !w.startsWith('row') && !w.startsWith('back-row'))
    ).toEqual([])
  })
})
