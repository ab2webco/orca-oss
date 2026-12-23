import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { office3dCab } from '../../../../shared/team-scene/team-office3d-elevator'
import type { Office3dRound } from '../../../../shared/team-scene/team-office3d-trip'
import { office3dDev } from './team-office3d-dev'
import { office3dLeadVisit } from './team-office3d-lead-visit'
import { teamSceneLeadLineText } from './team-scene-lead-line-text'

const roundFor = (reason: 'joined' | 'ciRed'): Office3dRound => ({
  steps: [
    {
      kind: 'hold',
      floor: 0,
      at: [3, 4],
      pose: 'talk',
      face: null,
      start: 10,
      dur: 4,
      note: { key: 'm', reason }
    }
  ],
  total: 14,
  cab: office3dCab(1)
})
const setup = (reason: 'joined' | 'ciRed') => {
  const world = new THREE.Group()
  const lead = office3dDev('lead', 'lead')
  const member = office3dDev('m', 'dev')
  lead.g.position.set(3, 0, 4)
  member.g.position.set(3, 0, 3)
  member.g.rotation.y = Math.PI
  world.add(lead.g, member.g)
  const visit = office3dLeadVisit({
    world,
    lead,
    round: roundFor(reason),
    members: new Map([['m', member]])
  })
  return { world, lead, member, visit }
}
const folderOf = (world: THREE.Object3D) => world.getObjectByName('office3d-folder') ?? null

describe("the lead's visit in the 3D Office", () => {
  it("passes a new member's folder from the lead's hand to the member's halfway through", () => {
    const { world, lead, member, visit } = setup('joined')
    visit.tick(9)
    expect(folderOf(world)?.visible ?? false).toBe(false)
    visit.tick(11)
    expect(folderOf(world)!.visible).toBe(true)
    expect(folderOf(world)!.parent).toBe(lead.arms[1])
    visit.tick(13)
    expect(folderOf(world)!.parent).toBe(member.arms[0])
    visit.tick(14.5)
    expect(folderOf(world)!.visible).toBe(false)
  })

  it('turns the member toward the lead, and on a red CI the member answers in turn', () => {
    const { member, visit } = setup('ciRed')
    visit.tick(10.5)
    expect(member.g.rotation.y).not.toBeCloseTo(Math.PI)
    const arm = (t: number) => (visit.tick(t), member.arms[0]!.rotation.x)
    expect(arm(10.5)).toBeCloseTo(0)
    expect(arm(11.5)).toBeLessThan(-0.9)
  })

  it("gives its line, the member's key and the reason, only during the visit", () => {
    const { visit } = setup('ciRed')
    const camera = new THREE.PerspectiveCamera(40, 2, 0.1, 100)
    camera.position.set(3, 4, 14)
    camera.lookAt(3, 1, 4)
    camera.updateMatrixWorld()
    const size = { width: 400, height: 200 }
    visit.tick(9)
    expect(visit.says(camera, size)).toBeNull()
    visit.tick(11)
    const said = visit.says(camera, size)!
    expect(said).toMatchObject({ key: 'm', reason: 'ciRed' })
    expect(said.top).toBeLessThan(said.feet)
    expect(teamSceneLeadLineText('ciRed', 'Mario')).toContain('Mario')
    expect(teamSceneLeadLineText('joined', 'Mario')).toContain('Mario')
  })

  it("gives the visited member's face on screen, for its line to keep clear of", () => {
    const { member, visit } = setup('ciRed')
    const camera = new THREE.PerspectiveCamera(40, 2, 0.1, 100)
    camera.position.set(3, 4, 14)
    camera.lookAt(3, 1, 4)
    camera.updateMatrixWorld()
    const size = { width: 880, height: 440 }
    visit.tick(11)
    const said = visit.says(camera, size)!
    const head = member.head.getWorldPosition(new THREE.Vector3()).project(camera)
    const hx = ((head.x + 1) / 2) * size.width
    const hy = ((1 - head.y) / 2) * size.height
    const { face } = said
    expect(face.width).toBeGreaterThan(4)
    expect(hx).toBeGreaterThan(face.left)
    expect(hx).toBeLessThan(face.left + face.width)
    expect(hy).toBeGreaterThan(face.top)
    expect(hy).toBeLessThan(face.top + face.height)
    // Laid out around it in the real building: team-office3d-welcome-view.test.ts.
  })

  it.each([
    [1400, 14],
    [1400, 11],
    [1000, 12.5]
  ])(
    'keeps the face box still while the member nods its answer, at %i px with the camera at z %d',
    (width, z) => {
      const { visit } = setup('ciRed')
      const camera = new THREE.PerspectiveCamera(40, 2, 0.1, 100)
      camera.position.set(3, 4, z)
      camera.lookAt(3, 1, 4)
      camera.updateMatrixWorld()
      let changes = 0
      let last = ''
      for (let t = 10; t < 14; t += 1 / 30) {
        visit.tick(t)
        const face = JSON.stringify(visit.says(camera, { width, height: width / 2 })!.face)
        changes += last !== '' && face !== last ? 1 : 0
        last = face
      }
      // Why changes, not distinct boxes: two boxes taking turns re-keyed the line every turn.
      expect(changes).toBe(0)
    }
  )
})
