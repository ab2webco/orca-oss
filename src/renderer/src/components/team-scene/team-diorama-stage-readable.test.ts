import * as THREE from 'three'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { teamDioramaLayoutOf } from '../../../../shared/team-scene/team-diorama-layout'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { dioramaCuesAfter, dioramaMoments, dioramaViewsOf } from './team-diorama-read'
import { dioramaStage } from './team-diorama-stage'
import { dioramaView, type DioramaCameraMode } from './team-diorama-view'

// ORCA-1561: in Show all at a 219 px panel the Figures "This computer" chip was 5 px tall.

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
  const renderer = {
    shadowMap: { enabled: false },
    setPixelRatio: vi.fn(),
    setClearColor: vi.fn(),
    setSize: vi.fn(),
    render: (scene: THREE.Scene, camera: THREE.OrthographicCamera) => {
      scenes.push(scene)
      cameras.push(camera)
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
    cues: dioramaCuesAfter(dioramaMoments(), input, layout, 0, true, 'normal'),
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
  return { stage, scene: scenes.at(-1)!, camera, size, toPx }
}

describe('Figures, readable under the camera buttons', () => {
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
