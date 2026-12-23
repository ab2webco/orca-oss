import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { teamOffice3dLayoutOf } from '../../../../shared/team-scene/team-office3d-layout'
import {
  office3dTraffic,
  office3dTrafficRead
} from '../../../../shared/team-scene/team-office3d-traffic'
import type { TeamSceneFloor } from '../../../../shared/team-scene/team-scene-floors'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { dioramaView } from './team-diorama-view'
import { office3dStage } from './team-office3d-stage'
import { layoutTeamSceneBubbles } from './team-scene-bubble-layout'

// ORCA-1692, m1 clip: welcoming the member at desk 3 (desks 1 and 2 taken, 4 and 5 free), the
// lead stood front left of its chair and hid it from the camera.
vi.stubGlobal('window', { devicePixelRatio: 1 })

const status = { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' }
const local: TeamHost = { kind: 'local' }
const floorOf = (keys: string[]): TeamSceneFloor => ({
  key: '',
  host: local,
  members: keys.map((paneKey) => ({ paneKey, decisions: [] }) as unknown as TeamMemberCard),
  cap: 5,
  running: keys.length,
  reachable: true,
  lead: true,
  taken: 0,
  free: 5 - keys.length
})
const MOVE = { at: 1, lift: 'raise' as const, to: 'Opus 5.5 · high', moment: 'editing' }
const inputOf = (keys: string[], red: string[] = [], moved: string[] = []): TeamSceneInput => ({
  ...(moved.length > 0 ? { steward: true as const } : {}),
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  members: keys.map((key) => ({
    key,
    name: key,
    characterKey: null,
    activity: 'working' as const,
    reportId: null,
    mergedPr: null,
    site: { stage: 1, broken: false },
    ...(red.includes(key) ? { ci: 'failure' as const } : {}),
    ...(moved.includes(key) ? { steward: MOVE } : {})
  }))
})
const layoutOf = (keys: string[]) =>
  teamOffice3dLayoutOf([floorOf(keys)], { leadAdvisor: false, steward: true })

type Box = { x0: number; x1: number; y0: number; y1: number }
/** The screen box of a figure's head and torso meshes, from their vertices: what a visitor must leave in view. */
const coreBox = (o: THREE.Object3D, camera: THREE.Camera, w: number, h: number): Box => {
  const out = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }
  const v = new THREE.Vector3()
  for (const name of ['head', 'torso']) {
    o.getObjectByName(name)!.traverse((m) => {
      const pos = m instanceof THREE.Mesh && m.visible ? m.geometry.getAttribute('position') : null
      for (let i = 0; pos && i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).project(camera)
        const x = ((v.x + 1) / 2) * w
        const y = ((1 - v.y) / 2) * h
        out.x0 = Math.min(out.x0, x)
        out.x1 = Math.max(out.x1, x)
        out.y0 = Math.min(out.y0, y)
        out.y1 = Math.max(out.y1, y)
      }
    })
  }
  return out
}
/** The share of `b` that `a` covers on screen. */
const covered = (a: Box, b: Box): number => {
  const x = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0))
  const y = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
  return (x * y) / ((b.x1 - b.x0) * (b.y1 - b.y0))
}

/** The lead mid-hold for `reason` by `key`, as the camera sees it at `width`. */
function visitAt(
  width: number,
  before: string[],
  after: string[],
  reason: 'joined' | 'ciRed' | 'stewarded',
  key: string,
  red: string[] = []
) {
  const moved = reason === 'stewarded' ? [key] : []
  const traffic = office3dTraffic()
  const steward = moved.length > 0
  office3dTrafficRead(
    traffic,
    layoutOf(before),
    { ...inputOf(before), ...(steward ? { steward: true as const } : {}) },
    0,
    'normal'
  )
  const layout = layoutOf(after)
  const input = inputOf(after, red, moved)
  office3dTrafficRead(traffic, layout, input, 10, 'normal')
  const walker = steward ? traffic.steward! : traffic.lead!
  const hold = walker.steps.find((s) => s.kind === 'hold' && s.note?.reason === reason)!
  expect(hold, reason).toBeDefined()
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
  const stage = office3dStage(fake, {
    width,
    dark: false,
    status,
    input,
    layout,
    pace: 'normal',
    view: dioramaView(),
    traffic,
    words: { thisMachine: 'This Mac', offline: 'Offline' }
  })
  stage.draw(hold.start + hold.dur / 2)
  const { scene, camera } = drawn!
  scene.updateMatrixWorld(true)
  const height = stage.height
  const name = steward ? 'office3d-steward' : 'office3d-lead'
  const lead = coreBox(scene.getObjectByName(name)!, camera, width, height)
  const over = (k: string) =>
    covered(lead, coreBox(scene.getObjectByName(`office3d-member-${k}`)!, camera, width, height))
  const said = steward ? null : stage.lead()!
  const face = said?.face ?? { left: 0, top: 0, width: 0, height: 0 }
  const line = !said
    ? [{ left: -1, top: -1, width: 0, height: 0 }]
    : layoutTeamSceneBubbles(
        [{ key: 'lead', anchor: { x: said.x, top: said.top }, width: 220, height: 40 }],
        { width, height },
        { obstacles: [face] }
      )
  const faceCovered = line.some(
    (b) =>
      b.left < face.left + face.width &&
      face.left < b.left + b.width &&
      b.top < face.top + face.height &&
      face.top < b.top + b.height
  )
  const result = {
    visited: over(key),
    others: after.filter((k) => k !== key).map(over),
    line: line.length,
    faceCovered
  }
  stage.dispose()
  return result
}

describe("the 3D Office lead's and steward's visits, as the camera sees them", () => {
  const cases: [string, string[], string[], 'joined' | 'ciRed' | 'stewarded', string, string[]][] =
    [
      ['a red CI at desk 1', ['a', 'b', 'c'], ['a', 'b', 'c'], 'ciRed', 'a', ['a']],
      ['a red CI at a middle desk', ['a', 'b', 'c'], ['a', 'b', 'c'], 'ciRed', 'b', ['b']],
      [
        'a red CI at the last desk',
        ['a', 'b', 'c', 'd', 'e'],
        ['a', 'b', 'c', 'd', 'e'],
        'ciRed',
        'e',
        ['e']
      ],
      ['a welcome at desk 3', ['a', 'b'], ['a', 'b', 'n'], 'joined', 'n', []],
      // The steward's tell: the same rule, on its own side, never the lead's spot (ORCA-1692).
      ['the steward at desk 1', ['a', 'b', 'c'], ['a', 'b', 'c'], 'stewarded', 'a', []],
      ['the steward at a middle desk', ['a', 'b', 'c'], ['a', 'b', 'c'], 'stewarded', 'b', []],
      [
        'the steward at the last desk',
        ['a', 'b', 'c', 'd', 'e'],
        ['a', 'b', 'c', 'd', 'e'],
        'stewarded',
        'e',
        []
      ]
    ]
  for (const width of [880, 1400]) {
    it.each(cases)(
      `leaves the head and torso clear for %s at ${width} px`,
      (_, before, after, reason, key, red) => {
        const seen = visitAt(width, before, after, reason, key, red)
        expect(seen.visited, 'the visited member').toBe(0)
        expect(Math.max(0, ...seen.others), 'the other seated members').toBe(0)
        expect(seen, "the lead's line, clear of the member's face").toMatchObject({
          line: 1,
          faceCovered: false
        })
      }
    )
  }
})
