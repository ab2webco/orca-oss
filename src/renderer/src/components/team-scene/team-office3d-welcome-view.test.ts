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
const inputOf = (keys: string[]): TeamSceneInput => ({
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  members: keys.map((key) => ({
    key,
    name: key,
    characterKey: null,
    activity: 'working' as const,
    reportId: null,
    mergedPr: null,
    site: { stage: 1, broken: false }
  }))
})
const layoutOf = (keys: string[]) =>
  teamOffice3dLayoutOf([floorOf(keys)], { leadAdvisor: false, steward: true })

/** A figure's screen x at its middle, from its feet and a head's height above them. */
const axisX = (o: THREE.Object3D, camera: THREE.Camera, w: number): number => {
  const feet = o.getWorldPosition(new THREE.Vector3())
  const head = feet.clone().setY(feet.y + 1.5 * o.scale.y)
  const x = (p: THREE.Vector3) => ((p.clone().project(camera).x + 1) / 2) * w
  return (x(feet) + x(head)) / 2
}
/** Screen px of one world unit across, at `o`. */
const unitPx = (o: THREE.Object3D, camera: THREE.Camera, w: number): number => {
  const at = o.getWorldPosition(new THREE.Vector3())
  const x = (p: THREE.Vector3) => ((p.clone().project(camera).x + 1) / 2) * w
  return Math.abs(x(at.clone().setX(at.x + 1)) - x(at))
}

describe("the 3D Office lead's welcome, as the camera sees it", () => {
  it.each([880, 1400])(
    'stands right of the newcomer at desk 3 and leaves its head and body in view at %i px',
    (width) => {
      const traffic = office3dTraffic()
      office3dTrafficRead(traffic, layoutOf(['a', 'b']), inputOf(['a', 'b']), 0, 'normal')
      const layout = layoutOf(['a', 'b', 'n'])
      office3dTrafficRead(traffic, layout, inputOf(['a', 'b', 'n']), 10, 'normal')
      const hold = traffic.lead!.steps.find(
        (s) => s.kind === 'hold' && s.note?.reason === 'joined'
      )!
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
        input: inputOf(['a', 'b', 'n']),
        layout,
        pace: 'normal',
        view: dioramaView(),
        traffic,
        words: { thisMachine: 'This Mac', offline: 'Offline' }
      })
      stage.draw(hold.start + hold.dur / 2)
      const { scene, camera } = drawn!
      scene.updateMatrixWorld(true)
      const lead = scene.getObjectByName('office3d-lead')!
      const them = scene.getObjectByName('office3d-member-n')!
      const apart = axisX(lead, camera, width) - axisX(them, camera, width)
      // Why 0.8 of a unit: about a figure's width, so the two bodies stand side by side, not one
      // over the other, as in the CI-red still.
      expect(apart / unitPx(them, camera, width), 'right of it, a body apart').toBeGreaterThan(0.8)
      stage.dispose()
    }
  )
})
