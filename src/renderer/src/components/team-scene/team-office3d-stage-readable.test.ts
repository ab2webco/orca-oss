import * as THREE from 'three'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import {
  OFFICE3D_DEPTH,
  teamOffice3dLayoutOf
} from '../../../../shared/team-scene/team-office3d-layout'
import type { TeamSceneFloor } from '../../../../shared/team-scene/team-scene-floors'
import type {
  TeamSceneInput,
  TeamSceneMemberInput
} from '../../../../shared/team-scene/team-scene-types'
import { dioramaView } from './team-diorama-view'
import { office3dPassOf } from './team-office3d-floor-passes'
import { office3dStage } from './team-office3d-stage'

// ORCA-1358: what a viewer must be able to see in the 3D Office: the lead and its asker clear of
// a floor chip, Jev's and the lead's rings at full size, and a pick on every drawn member.

const status = { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' }
const floor = (key: string, keys: string[]): TeamSceneFloor => ({
  key,
  host: key
    ? { kind: 'remote', name: key, environmentId: `env-${key}`, reachable: true }
    : { kind: 'local' },
  members: keys.map((paneKey) => ({ paneKey, decisions: [] }) as unknown as TeamMemberCard),
  cap: keys.length,
  running: keys.length,
  reachable: true,
  lead: key === '',
  taken: 0,
  free: 0
})
const member = (key: string, activity: TeamSceneMemberInput['activity']): TeamSceneMemberInput => ({
  key,
  name: key,
  characterKey: null,
  activity,
  reportId: null,
  mergedPr: null,
  site: { stage: 1, broken: false }
})
const input = (members: TeamSceneMemberInput[]): TeamSceneInput => ({
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  members
})
const renderer = () => {
  const scenes: THREE.Scene[] = []
  const cameras: THREE.OrthographicCamera[] = []
  const fake = {
    shadowMap: { enabled: false },
    setPixelRatio: vi.fn(),
    setClearColor: vi.fn(),
    setSize: vi.fn(),
    clear: vi.fn(),
    render: (scene: THREE.Scene, camera: THREE.OrthographicCamera) => {
      scenes.push(scene)
      cameras.push(camera)
    }
  }
  return { fake: fake as unknown as THREE.WebGLRenderer, scenes, cameras }
}
const args = {
  dark: false,
  status,
  pace: 'normal',
  words: { thisMachine: 'This computer', offline: 'Offline' }
}

vi.stubGlobal('window', { devicePixelRatio: 1 })
afterEach(() => vi.clearAllMocks())

describe('the 3D Office stage, readable at every width', () => {
  // ORCA-1358: Jev's balcony chair is half a unit across from the lead's desk, a level up; the
  // ring once took the lead as Jev's neighbour and shrank to a few pixels, and the lead's with it.
  it('rings Jev and the lead at their full size, a figure on the other level is no neighbour', () => {
    const r = renderer()
    const stage = office3dStage(r.fake, {
      ...args,
      width: 350,
      input: input([member('a', 'working')]),
      layout: teamOffice3dLayoutOf([floor('', ['a'])], { steward: false, leadAdvisor: true })
    })
    stage.draw(1)
    const scene = r.scenes.at(-1)!
    let ring: THREE.Mesh | null = null
    scene.traverse((o) => {
      if ((o as THREE.Mesh).geometry?.type === 'RingGeometry' && o.renderOrder === 10) {
        ring = o as THREE.Mesh
      }
    })
    const outer = () => ring!.getWorldScale(new THREE.Vector3()).x
    stage.light('advisor')
    stage.draw(1.1)
    expect(ring!.visible).toBe(true)
    expect(outer()).toBeCloseTo(0.68 * 1.6, 2)
    stage.light('lead')
    stage.draw(1.2)
    expect(outer()).toBeCloseTo(0.68 * 1.6 * 1.12, 2)
    stage.dispose()
  })

  // ORCA-1358: kept legible over the whole building, "This computer · 7/7" reached the lead's
  // office and hid the lead and its asker, at every panel width in Show all.
  it("keeps the lead floor's chip left of the lead's office in Show all, at 219 and 349", () => {
    const keys = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    const layout = teamOffice3dLayoutOf([floor('', keys)], { steward: false, leadAdvisor: true })
    const office = layout.floors.find((f) => f.office)!
    // A chip is as wide as its text: about 16 px a letter in its 30 px Geist.
    const ctx: object = new Proxy(
      {},
      {
        get: (_, key) =>
          key === 'measureText' ? (text: string) => ({ width: text.length * 16 }) : () => ctx,
        set: () => true
      }
    )
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx })
    })
    onTestFinished(() => {
      vi.stubGlobal('document', undefined)
    })
    for (const width of [219, 349]) {
      const r = renderer()
      const view = dioramaView()
      view.mode = 'all'
      const stage = office3dStage(r.fake, {
        width,
        ...args,
        input: input(keys.map((k) => member(k, 'working'))),
        layout,
        view
      })
      for (let t = 0; t < 8; t += 0.1) {
        stage.draw(t)
      }
      const cam = r.cameras.at(-1)!
      cam.updateMatrixWorld(true)
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0)
      let chip: THREE.Sprite | null = null
      r.scenes.at(-1)!.traverse((o) => {
        if ((o as THREE.Sprite).isSprite && o.userData.base && o.userData.base.y > office.y - 1) {
          chip = o as THREE.Sprite
        }
      })
      expect(chip, `no chip for the lead's floor at ${width}`).not.toBeNull()
      const officeLeft = new THREE.Vector3(office.width, office.y, OFFICE3D_DEPTH).dot(right)
      const chipRight = chip!.position.dot(right) + chip!.scale.x
      expect(chipRight, `the chip reaches the lead's office at ${width}`).toBeLessThan(officeLeft)
      expect(chip!.visible).toBe(true)
      // The name is cut only where the whole chip cannot end before the office: never the count.
      const full = ('This computer · 7/7'.length * 16 + 32) / 48
      const aspect = chip!.scale.x / chip!.scale.y
      if (width === 349) {
        expect(aspect).toBeCloseTo(full)
      } else {
        expect(aspect).toBeLessThan(full)
      }
      stage.dispose()
    }
  })

  // ORCA-1358 D4: at a 768 window (a 447 px canvas) a 3% pointer sweep lit no point on Bo.
  it('picks every seated member where it is drawn on a 447 px canvas, following or showing all', () => {
    const keys = ['ada', 'bo', 'cy', 'di']
    const floors = [floor('', keys), floor('m2', ['fi']), floor('gpu-box', ['gu'])]
    for (const mode of ['lead', 'all'] as const) {
      const r = renderer()
      const view = dioramaView()
      view.mode = mode
      const stage = office3dStage(r.fake, {
        width: 447,
        ...args,
        input: input([...keys, 'fi', 'gu'].map((k) => member(k, 'working'))),
        layout: teamOffice3dLayoutOf(floors, { steward: false, leadAdvisor: true }),
        view
      })
      for (let t = 0; t < 8; t += 0.1) {
        stage.draw(t)
      }
      const cam = r.cameras.at(-1)!
      const scene = r.scenes.at(-1)!
      cam.updateMatrixWorld(true)
      scene.updateMatrixWorld(true)
      const size = { width: 447, height: stage.height }
      const seated: THREE.Object3D[] = []
      scene.traverse((o) => {
        if (o.userData.seated === 'member') {
          seated.push(o)
        }
      })
      expect(seated).toHaveLength(6)
      const toPx = (p: THREE.Vector3) => {
        const n = p.clone().project(cam)
        return { x: ((n.x + 1) / 2) * size.width, y: ((1 - n.y) / 2) * size.height }
      }
      const picked: (string | null)[] = []
      for (const figure of seated) {
        const box = new THREE.Box3().setFromObject(figure)
        const px = toPx(box.getCenter(new THREE.Vector3()))
        if (px.x >= 0 && px.x <= size.width && px.y >= 0 && px.y <= size.height) {
          picked.push(stage.pick(px, size))
        }
      }
      // Each drawn member names itself: six different keys in Show all, every one in frame.
      expect(picked).not.toContain(null)
      expect(new Set(picked).size).toBe(picked.length)
      if (mode === 'all') {
        expect([...picked].sort()).toEqual([...keys, 'fi', 'gu'].sort())
      }
      stage.dispose()
    }
  })

  // ORCA-1561: following the lead put Jev's balcony and the desk row at the frame's top edge, under
  // Follow the lead and Show all, and at 279 px "This computer · 7/7" reached under them.
  it('following the lead keeps Jev, every desk and the floor chip below the camera buttons', () => {
    const band = 40
    const keys = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    const ctx: object = new Proxy(
      {},
      {
        get: (_, key) =>
          key === 'measureText' ? (text: string) => ({ width: text.length * 16 }) : () => ctx,
        set: () => true
      }
    )
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx })
    })
    onTestFinished(() => {
      vi.stubGlobal('document', undefined)
    })
    for (const width of [219, 279, 447, 1119]) {
      const r = renderer()
      const stage = office3dStage(r.fake, {
        width,
        height: 176,
        ...args,
        input: input(keys.map((k) => member(k, 'working'))),
        layout: teamOffice3dLayoutOf([floor('', keys)], { steward: false, leadAdvisor: true }),
        view: dioramaView(),
        covered: band
      })
      for (let t = 0; t < 8; t += 0.1) {
        stage.draw(t)
      }
      const cam = r.cameras.at(-1)!
      const scene = r.scenes.at(-1)!
      cam.updateMatrixWorld(true)
      scene.updateMatrixWorld(true)
      const toPx = (p: THREE.Vector3) => {
        const n = p.clone().project(cam)
        return { x: ((n.x + 1) / 2) * width, y: ((1 - n.y) / 2) * stage.height }
      }
      const seated: [string, THREE.Object3D][] = []
      scene.traverse((o) => {
        if (o.userData.seated) {
          seated.push([o.userData.seated, o])
        }
      })
      // The seven at their desks, Jev on its balcony and the lead.
      expect(seated.map(([who]) => who).sort()).toEqual(
        ['advisor', 'lead', ...keys.map(() => 'member')].sort()
      )
      for (const [who, figure] of seated) {
        const box = new THREE.Box3().setFromObject(figure)
        const [top, feet] = [toPx(box.max), toPx(box.min)]
        expect(top.y, `${who} is under the camera buttons at ${width}`).toBeGreaterThanOrEqual(band)
        expect(feet.y, `${who} is below the frame at ${width}`).toBeLessThanOrEqual(stage.height)
        expect(Math.min(top.x, feet.x)).toBeGreaterThanOrEqual(0)
        expect(Math.max(top.x, feet.x)).toBeLessThanOrEqual(width)
      }
      const ppu = width / ((cam.right - cam.left) / cam.zoom)
      scene.traverse((o) => {
        if ((o as THREE.Sprite).isSprite && o.userData.base && o.visible) {
          const top = toPx(o.position).y
          expect(
            top,
            `a floor chip is under the camera buttons at ${width}`
          ).toBeGreaterThanOrEqual(band)
          expect(top + o.scale.y * ppu).toBeLessThanOrEqual(stage.height)
          // ORCA-1561: drawn after every floor, so no later floor's slab paints over the chip.
          expect(office3dPassOf(o, 1)).toBe(1)
          // ORCA-1561: at 219 the cut "This compu… · 7/7" lay over two seated members.
          const left = toPx(o.position).x
          const chip = { x0: left, x1: left + o.scale.x * ppu, y0: top, y1: top + o.scale.y * ppu }
          for (const [who, figure] of seated) {
            const box = new THREE.Box3().setFromObject(figure)
            const pts = [box.min.x, box.max.x].flatMap((x) =>
              [box.min.y, box.max.y].flatMap((y) =>
                [box.min.z, box.max.z].map((z) => toPx(new THREE.Vector3(x, y, z)))
              )
            )
            const [xs, ys] = [pts.map((p) => p.x), pts.map((p) => p.y)]
            const meets =
              chip.x0 < Math.max(...xs) &&
              Math.min(...xs) < chip.x1 &&
              chip.y0 < Math.max(...ys) &&
              Math.min(...ys) < chip.y1
            expect(meets, `a floor chip covers ${who} at ${width}`).toBe(false)
          }
        }
      })
      stage.dispose()
    }
  })
})
