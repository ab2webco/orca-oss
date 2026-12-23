import * as THREE from 'three'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { teamDioramaLayoutOf } from '../../../../shared/team-scene/team-diorama-layout'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { dioramaCuesAfter, dioramaMoments, dioramaViewsOf } from './team-diorama-read'
import { dioramaStage } from './team-diorama-stage'
import { dioramaView, type DioramaCameraMode } from './team-diorama-view'

// ORCA-1561: what a viewer must reach in Figures. Following the lead drew Jev's tower under the
// camera buttons, and in Show all at a 219 px panel the "This computer" chip was 5 px tall.

const BAND = 40
const status = { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' }
const home = ['ada', 'bo', 'cy', 'di']
const input: TeamSceneInput = {
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: { line: null },
  members: [...home, 'x', 'y'].map((key) => ({
    key,
    name: key,
    characterKey: null,
    activity: 'working',
    reportId: null,
    mergedPr: null,
    site: { stage: 2, broken: false }
  }))
}
// A chip is as wide as its text: about 16 px a letter in its 30 px Geist.
const ctx: object = new Proxy(
  {},
  {
    get: (_, key) =>
      key === 'measureText' ? (text: string) => ({ width: text.length * 16 }) : () => ctx,
    set: () => true
  }
)
vi.stubGlobal('window', { devicePixelRatio: 1 })
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) })
afterAll(() => {
  vi.unstubAllGlobals()
})

/** Home with four members and Jev's tower, and the two paired machines of the Mac capture. */
function stageAt(width: number, mode: DioramaCameraMode) {
  const layout = teamDioramaLayoutOf(
    [
      { key: '', name: '', home: true, reachable: true, members: home, cap: null, taken: 0 },
      { key: 'm2', name: 'm2', home: false, reachable: true, members: ['x'], cap: 2, taken: 0 },
      { key: 'gpu', name: 'gpu', home: false, reachable: true, members: ['y'], cap: 2, taken: 0 }
    ],
    undefined,
    width < 300
  )
  const cameras: THREE.OrthographicCamera[] = []
  const scenes: THREE.Scene[] = []
  // Each render's layer mask and the meshes it would draw, for the overlay pass.
  const passes: { mask: number; drawn: THREE.Object3D[] }[] = []
  const renderer = {
    shadowMap: { enabled: false },
    setPixelRatio: vi.fn(),
    clearDepth: vi.fn(),
    setClearColor: vi.fn(),
    setSize: vi.fn(),
    render: (scene: THREE.Scene, camera: THREE.OrthographicCamera) => {
      scenes.push(scene)
      cameras.push(camera)
      const drawn: THREE.Object3D[] = []
      scene.traverseVisible((o) => {
        if ((o as THREE.Mesh).isMesh && o.layers.test(camera.layers)) {
          drawn.push(o)
        }
      })
      passes.push({ mask: camera.layers.mask, drawn })
    }
  } as unknown as THREE.WebGLRenderer
  const view = dioramaView()
  view.mode = mode
  const stage = dioramaStage(renderer, {
    width,
    dark: false,
    status,
    input,
    layout,
    views: dioramaViewsOf(input),
    cues: dioramaCuesAfter(dioramaMoments(), input, layout, 0, true, 'normal', [], [], new Map()),
    lite: false,
    pace: 'normal',
    view,
    covered: BAND,
    words: { thisMachine: 'This computer', offline: 'Offline' }
  })
  for (let t = 0; t < 8; t += 0.1) {
    stage.draw(t)
  }
  const camera = cameras.at(-1)!
  camera.updateMatrixWorld(true)
  scenes.at(-1)!.updateMatrixWorld(true)
  const size = { width, height: stage.height }
  const toPx = (p: THREE.Vector3) => {
    const n = p.clone().project(camera)
    return { x: ((n.x + 1) / 2) * width, y: ((1 - n.y) / 2) * stage.height }
  }
  return { stage, scene: scenes.at(-1)!, camera, size, toPx, passes, renderer }
}

/** Every px, on a 3 px grid round `at`, where a pointer picks `key`. */
function pickedPx(
  { stage, size }: ReturnType<typeof stageAt>,
  key: string,
  at: { x: number; y: number }
): { x: number; y: number }[] {
  const hits: { x: number; y: number }[] = []
  for (let y = Math.max(0, at.y - 90); y < Math.min(size.height, at.y + 30); y += 3) {
    for (let x = Math.max(0, at.x - 40); x < Math.min(size.width, at.x + 40); x += 3) {
      if (stage.pick({ x, y }, size) === key) {
        hits.push({ x, y })
      }
    }
  }
  return hits
}

/** Where `key`'s ring lights: its feet, the spot its figure stands on. */
function feetOf(s: ReturnType<typeof stageAt>, key: string): THREE.Vector3 {
  s.stage.light(key)
  s.stage.draw(8)
  let ring: THREE.Object3D | null = null
  s.scene.traverse((o) => {
    if ((o as THREE.Mesh).geometry?.type === 'RingGeometry' && o.renderOrder === 10) {
      ring = o
    }
  })
  s.stage.light(null)
  return (ring as unknown as THREE.Object3D).getWorldPosition(new THREE.Vector3())
}

describe('Figures, readable under the camera buttons', () => {
  it('following the lead at 219, 279 and 1119 px, Jev and the lead are reached below the buttons', () => {
    for (const width of [219, 279, 1119]) {
      const s = stageAt(width, 'lead')
      for (const key of ['advisor', 'lead']) {
        const hits = pickedPx(s, key, s.toPx(feetOf(s, key)))
        expect(hits.length, `no pointer reaches ${key} at ${width}`).toBeGreaterThan(0)
        const top = Math.min(...hits.map((h) => h.y))
        expect(top, `${key} is under the camera buttons at ${width}`).toBeGreaterThanOrEqual(BAND)
      }
      s.stage.dispose()
    }
  })

  // ORCA-1561: following framed the whole island and the tower's roof hid Jev's lit ring.
  it('draws a lit figure and its ring again over the scenery, depth cleared first', () => {
    const s = stageAt(1119, 'lead')
    s.stage.light('advisor')
    s.passes.length = 0
    s.stage.draw(9)
    expect(s.passes.map((p) => p.mask)).toEqual([1, 2])
    expect(s.renderer.clearDepth).toHaveBeenCalled()
    const over = s.passes[1]!.drawn
    const rings = over.filter((o) => (o as THREE.Mesh).geometry.type === 'RingGeometry')
    expect(rings, 'the ring and its ink').toHaveLength(2)
    expect(over.length, 'Jev itself, before its ring').toBeGreaterThan(rings.length)
    // Unlit, nothing is drawn over the frame.
    s.stage.light(null)
    s.passes.length = 0
    s.stage.draw(9.1)
    expect(s.passes.map((p) => p.mask)).toEqual([1])
    s.stage.dispose()
  })

  it('in Show all at 219 and 279 px, the "This computer" chip is 20 px tall and covers no figure', () => {
    for (const width of [219, 279]) {
      const s = stageAt(width, 'all')
      const ppu = width / ((s.camera.right - s.camera.left) / s.camera.zoom)
      let chip: THREE.Sprite | null = null
      s.scene.traverse((o) => {
        // "This computer": 13 letters, so (13 * 16 + 32) / 48 wide for each unit tall.
        if ((o as THREE.Sprite).isSprite && Math.abs(o.scale.x / o.scale.y - 5) < 0.01) {
          chip = o as THREE.Sprite
        }
      })
      expect(chip, `no home chip at ${width}`).not.toBeNull()
      const c = chip as unknown as THREE.Sprite
      expect(c.visible, `the home chip is hidden at ${width}`).toBe(true)
      const [w, h] = [c.scale.x * ppu, c.scale.y * ppu]
      expect(h, `the home chip is under 20 px at ${width}`).toBeGreaterThanOrEqual(19.9)
      const at = s.toPx(c.getWorldPosition(new THREE.Vector3()))
      const rect = { x: at.x - c.center.x * w, y: at.y - (1 - c.center.y) * h }
      expect(rect.x).toBeGreaterThanOrEqual(0)
      expect(rect.x + w).toBeLessThanOrEqual(width)
      expect(rect.y).toBeGreaterThanOrEqual(BAND)
      expect(rect.y + h).toBeLessThanOrEqual(s.size.height)
      for (let y = rect.y; y <= rect.y + h; y += 2) {
        for (let x = rect.x; x <= rect.x + w; x += 2) {
          expect(s.stage.pick({ x, y }, s.size), `the chip covers a figure at ${width}`).toBeNull()
        }
      }
      s.stage.dispose()
    }
  })
})
