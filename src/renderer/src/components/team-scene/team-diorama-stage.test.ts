import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { teamDioramaLayoutOf } from '../../../../shared/team-scene/team-diorama-layout'
import type {
  TeamSceneActivity,
  TeamSceneInput
} from '../../../../shared/team-scene/team-scene-types'
import { dioramaCuesAfter, dioramaMoments, dioramaViewsOf } from './team-diorama-read'
import { dioramaStage } from './team-diorama-stage'
import { DIORAMA_INK } from './team-diorama-unit-parts'
import { dioramaView } from './team-diorama-view'

const status = { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' }
// `a` works at its plot, `r` is blocked and rests by the fire, `x` on m2 asks, so the lead rows out.
const members: [string, TeamSceneActivity][] = [
  ['a', 'working'],
  ['r', 'blocked'],
  ['x', 'needsYou']
]
const input: TeamSceneInput = {
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  members: members.map(([key, activity]) => ({
    key,
    name: key,
    characterKey: null,
    activity,
    reportId: null,
    mergedPr: null,
    site: { stage: 2, broken: false }
  }))
}
const layout = teamDioramaLayoutOf([
  { key: '', name: '', home: true, reachable: true, members: ['a', 'r'], cap: null, taken: 0 },
  { key: 'm2', name: 'm2', home: false, reachable: true, members: ['x'], cap: 2, taken: 0 }
])

const stageOf = () => {
  const scenes: THREE.Scene[] = []
  const cameras: THREE.Camera[] = []
  const renderer = {
    shadowMap: { enabled: false },
    setPixelRatio: vi.fn(),
    clearDepth: vi.fn(),
    setClearColor: vi.fn(),
    setSize: vi.fn(),
    render: (scene: THREE.Scene, camera: THREE.Camera) => {
      scenes.push(scene)
      cameras.push(camera)
    }
  } as unknown as THREE.WebGLRenderer
  const moments = dioramaMoments()
  dioramaCuesAfter(moments, input, layout, 0, false, 'normal', [], [], new Map())
  const cues = dioramaCuesAfter(moments, input, layout, 5, false, 'normal', [], [], new Map())
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  const stage = dioramaStage(renderer, {
    width: 350,
    dark: false,
    status,
    input,
    layout,
    views: dioramaViewsOf(input),
    cues,
    lite: false,
    pace: 'normal',
    view: dioramaView()
  })
  vi.unstubAllGlobals()
  return { stage, scenes, cameras }
}

const ringOf = (scene: THREE.Scene) => {
  let ring: THREE.Mesh | null = null
  scene.traverse((o) => {
    if ((o as THREE.Mesh).geometry?.type === 'RingGeometry' && o.renderOrder === 10) {
      ring = o as THREE.Mesh
    }
  })
  return ring as unknown as THREE.Mesh
}
const drawn = (o: THREE.Object3D): boolean => o.visible && (!o.parent || drawn(o.parent))
const within = (o: THREE.Object3D, root: THREE.Object3D): boolean =>
  o === root || (o.parent !== null && within(o.parent, root))

/** The height of the first drawn surface straight under `at`, past the figure and the ring. */
const surfaceUnder = (
  scene: THREE.Scene,
  camera: THREE.Camera,
  at: THREE.Vector3,
  skip: THREE.Object3D[]
): number => {
  const ray = new THREE.Raycaster(at.clone().setY(50), new THREE.Vector3(0, -1, 0))
  ray.camera = camera
  const hit = ray
    .intersectObject(scene, true)
    .find((h) => drawn(h.object) && !skip.some((s) => within(h.object, s)))
  return hit!.point.y
}

// ORCA-1361: a seated figure's origin sinks under the island or the boat's deck, and so did its ring.
describe('the Figures hover ring', () => {
  it('lies on the surface a standing member, a resting member and the lead in its boat rest on', () => {
    const { stage, scenes, cameras } = stageOf()
    stage.draw(20)
    const scene = scenes.at(-1)!
    const camera = cameras.at(-1)!
    const ring = ringOf(scene)
    const where = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3())
    // The lit figure: the one under the ring's centre, at a figure's scale (the boat is at 1).
    const figure = () => {
      scene.updateMatrixWorld(true)
      const at = where(ring)
      return scene.children
        .flatMap((c) => c.children)
        .find((o) => o.scale.x > 1.5 && Math.hypot(where(o).x - at.x, where(o).z - at.z) < 1e-6)!
    }
    const lit = (key: string, t: number) => {
      stage.light(key)
      stage.draw(t)
      expect(ring.visible, key).toBe(true)
      const f = figure()
      expect(f, key).toBeDefined()
      const ground = surfaceUnder(scene, camera, where(ring), [f, ring])
      return { ring: where(ring).y, ground, origin: where(f).y }
    }

    const standing = lit('a', 20.1)
    expect(standing.ring).toBeGreaterThanOrEqual(standing.ground)
    expect(standing.ring - standing.ground).toBeLessThan(0.1)

    const resting = lit('r', 20.2)
    // The sit lowers the origin under the island; the ring stays on top of it.
    expect(resting.origin).toBeLessThan(resting.ground)
    expect(resting.ring).toBeGreaterThanOrEqual(resting.ground)
    expect(resting.ring - resting.ground).toBeLessThan(0.1)

    // The lead rows to `x` on m2: the first moment it sits in its boat, its origin under the sea.
    stage.light('lead')
    let rowing: number | null = null
    for (let t = 5; t < 120 && rowing === null; t += 0.25) {
      stage.draw(t)
      rowing = where(figure()).y < -1 ? t : null
    }
    expect(rowing).not.toBeNull()
    const boat = lit('lead', rowing!)
    expect(boat.origin).toBeLessThan(boat.ground)
    expect(boat.ring).toBeGreaterThanOrEqual(boat.ground)
    expect(boat.ring - boat.ground).toBeLessThan(0.1)
    stage.dispose()
  })

  // ORCA-1551: a 0.6 ring, sized for a scale-1 figure, hid under a seated member drawn at 1.6.
  it('reaches past the body of a standing and a resting member, with an ink edge around its band', () => {
    const { stage, scenes } = stageOf()
    stage.draw(20)
    const scene = scenes.at(-1)!
    const ring = ringOf(scene)
    const where = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3())
    for (const [key, t] of [
      ['a', 20.1],
      ['r', 20.2]
    ] as const) {
      stage.light(key)
      stage.draw(t)
      scene.updateMatrixWorld(true)
      const at = where(ring)
      const f = scene.children
        .flatMap((c) => c.children)
        .find((o) => o.scale.x > 1.5 && Math.hypot(where(o).x - at.x, where(o).z - at.z) < 1e-6)!
      // The body's widest reach across the ground, from its centre: the head or a swung tool.
      const box = new THREE.Box3().setFromObject(f)
      const reach = Math.max(
        ...[box.min.x - at.x, box.max.x - at.x, box.min.z - at.z, box.max.z - at.z].map(Math.abs)
      )
      const outer = ring.getWorldScale(new THREE.Vector3()).x
      expect(outer, `${key} reach ${reach}`).toBeGreaterThan(reach + 0.1)
    }
    const ink = ring.children.find((o) => (o as THREE.Mesh).geometry?.type === 'RingGeometry')
    const band = (ring.geometry as THREE.RingGeometry).parameters
    const edge = (ink as THREE.Mesh).geometry as THREE.RingGeometry
    expect(((ink as THREE.Mesh).material as THREE.MeshBasicMaterial).color.getHex()).toBe(
      DIORAMA_INK
    )
    expect(edge.parameters.innerRadius).toBeLessThan(band.innerRadius)
    expect(edge.parameters.outerRadius).toBeGreaterThan(band.outerRadius)
    expect(ink!.renderOrder).toBeLessThan(ring.renderOrder)
    stage.dispose()
  })

  // Owner, ORCA-1692: the lead's visit must read as a talk, with the member's name and why.
  it('gives the lead its line by the member who asked, for at least 4.5 s once it arrives', () => {
    const { stage } = stageOf()
    vi.stubGlobal('window', { devicePixelRatio: 1 })
    const shown: number[] = []
    for (let t = 0; t < 90; t += 0.1) {
      stage.draw(t)
      const said = stage.lead()
      if (said) {
        expect(said.key).toBe('x')
        expect(said.top).toBeLessThanOrEqual(said.feet)
        shown.push(t)
      }
    }
    vi.unstubAllGlobals()
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.at(-1)! - shown[0]!).toBeGreaterThanOrEqual(4.3)
    expect(shown.at(-1)!).toBeLessThan(89)
  })
})
