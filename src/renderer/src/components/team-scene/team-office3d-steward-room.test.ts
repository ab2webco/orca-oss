import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { teamOffice3dLayoutOf } from '../../../../shared/team-scene/team-office3d-layout'
import type { TeamSceneFloor } from '../../../../shared/team-scene/team-scene-floors'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { DAY, dioramaKit } from './team-diorama-kit'
import { dioramaView } from './team-diorama-view'
import { OFFICE3D_DAY } from './team-office3d-floor'
import { office3dStage } from './team-office3d-stage'
import { office3dStewardOffice } from './team-office3d-steward-office'
import { office3dLeadOffice } from './team-office3d-wing'

vi.stubGlobal('window', { devicePixelRatio: 1 })

const status = { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' }
const host = (name: string): TeamHost =>
  name ? { kind: 'remote', name, environmentId: `env-${name}`, reachable: true } : { kind: 'local' }
const floor = (key: string, keys: string[]): TeamSceneFloor => ({
  key,
  host: host(key),
  members: keys.map((paneKey) => ({ paneKey, decisions: [] }) as unknown as TeamMemberCard),
  cap: 5,
  running: keys.length,
  reachable: true,
  lead: key === '',
  taken: 0,
  free: 5 - keys.length
})
const building = (leadAdvisor: boolean) =>
  teamOffice3dLayoutOf([floor('', ['a', 'b'])], { leadAdvisor, steward: true })
const team: TeamSceneInput = {
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  members: ['a', 'b'].map((key) => ({
    key,
    name: key,
    characterKey: null,
    activity: 'working' as const,
    reportId: null,
    mergedPr: null,
    site: { stage: 1, broken: false }
  }))
} as TeamSceneInput

describe("the steward's office in the 3D Office (lead review, ORCA-1692)", () => {
  it("keeps the lead's bookshelf clear of the stair that comes down beside it", () => {
    const lead = building(false).floors.find((f) => f.stewardOffice)!
    const office = office3dLeadOffice(dioramaKit(DAY, status), OFFICE3D_DAY, lead)
    office.updateMatrixWorld(true)
    const shelf = new THREE.Box3().setFromObject(office.getObjectByName('office3d-lead-shelf')!)
    // The steps turn on a 0.25 radius and are 0.5 wide: they reach 0.5 from the stair's axis.
    expect(shelf.max.x).toBeLessThanOrEqual(lead.stewardOffice!.stair[0] - 0.5 - 0.05)
  })

  it('opens a stairwell in its floor where the steps arrive', () => {
    const lead = building(false).floors.find((f) => f.stewardOffice)!
    const room = office3dStewardOffice(dioramaKit(DAY, status), OFFICE3D_DAY, lead, false)!
    room.group.updateMatrixWorld(true)
    const well = room.group.getObjectByName('office3d-stairwell')!
    const at = well.getWorldPosition(new THREE.Vector3())
    expect([at.x, at.z]).toEqual(lead.stewardOffice!.stair)
  })

  it.each([false, true])(
    'from the default camera no glass post stands across a seated figure on the balcony, with Jev: %s',
    (advisor) => {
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
        const stage = office3dStage(fake, {
          width,
          dark: false,
          status,
          input: team,
          layout: building(advisor),
          pace: 'normal',
          view: dioramaView(),
          words: { thisMachine: 'This Mac', offline: 'Offline' }
        })
        stage.draw(5)
        const { scene, camera } = drawn!
        scene.updateMatrixWorld(true)
        const spanOf = (o: THREE.Object3D) => {
          const box = new THREE.Box3().setFromObject(o)
          const ps: THREE.Vector3[] = []
          for (const x of [box.min.x, box.max.x]) {
            for (const y of [box.min.y, box.max.y]) {
              for (const z of [box.min.z, box.max.z]) {
                ps.push(new THREE.Vector3(x, y, z).project(camera))
              }
            }
          }
          const xs = ps.map((p) => p.x)
          const ys = ps.map((p) => p.y)
          return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] as const
        }
        const seated: THREE.Object3D[] = []
        const posts: THREE.Object3D[] = []
        scene.traverse((o) => {
          if (o.userData.seated === 'advisor' || o.userData.seated === 'steward') {
            seated.push(o)
          }
          if (
            o instanceof THREE.Mesh &&
            o.geometry instanceof THREE.BoxGeometry &&
            o.geometry.parameters.width === 0.1 &&
            o.geometry.parameters.depth === 0.1 &&
            o.geometry.parameters.height > 3
          ) {
            posts.push(o)
          }
        })
        expect(seated, `${width}`).toHaveLength(advisor ? 2 : 1)
        for (const figure of seated) {
          const [f0, f1, fy0, fy1] = spanOf(figure)
          // The middle of the figure, its head and body, stays clear of every post.
          const [m0, m1] = [f0 + (f1 - f0) * 0.2, f1 - (f1 - f0) * 0.2]
          for (const post of posts) {
            const [p0, p1, py0, py1] = spanOf(post)
            const box = new THREE.Box3().setFromObject(post)
            const figureBox = new THREE.Box3().setFromObject(figure)
            const inFront = box.max.z > figureBox.max.z
            const crosses = p1 > m0 && p0 < m1 && py1 > fy0 && py0 < fy1
            expect(inFront && crosses, `${width} ${figure.userData.seated}`).toBe(false)
          }
        }
      }
    }
  )

  it("puts the steward's figure under the pointer where it sits, so its Team face lights it", () => {
    let drawn: { camera: THREE.Camera; scene: THREE.Scene } | null = null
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
      width: 880,
      dark: false,
      status,
      input: team,
      layout: building(true),
      pace: 'normal',
      view: dioramaView(),
      words: { thisMachine: 'This Mac', offline: 'Offline' }
    })
    stage.draw(5)
    let steward: THREE.Object3D | null = null
    drawn!.scene.traverse((o) => {
      if (o.userData.seated === 'steward') {
        steward = o
      }
    })
    const head = new THREE.Box3()
      .setFromObject(steward!)
      .getCenter(new THREE.Vector3())
      .project(drawn!.camera)
    const size = { width: 880, height: stage.height }
    const at = { x: ((head.x + 1) / 2) * size.width, y: ((1 - head.y) / 2) * size.height }
    expect(stage.pick(at, size)).toBe('steward')
  })
})
