// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOON } from '../../../../../resources/claude-plugins/orca-game/hooks/hd-daylight'
import { QUEST_SCENE } from '../../../../../resources/claude-plugins/orca-game/hooks/scenes/quest'
import { LEAD_SPOT } from '../../../../shared/team-scene/team-scene-lead-rounds'
import { seatPlanOf } from '../../../../shared/team-scene/team-scene-seats'
import type {
  TeamSceneActor,
  TeamSceneMemberInput
} from '../../../../shared/team-scene/team-scene-types'
import { createPixelPainter } from './team-scene-pixel-painter'
import { recordingContext, type RecordedCall } from './team-scene-recording-context'

const COLORS = { attention: '#ff0001', done: '#00ff02', working: '#0000f3', risk: '#ffaa04' }
const PIXEL = 3
// Hat to eyes: the rows that tell one Pixel character from another.
const HEAD_ROWS = 5

const member = (key: string): TeamSceneMemberInput => ({
  key,
  name: key,
  characterKey: null,
  activity: 'resting',
  reportId: null,
  mergedPr: null,
  site: { stage: 0, broken: false }
})

const actorAt = (
  key: string,
  spot: { x: number; depth: number },
  role: TeamSceneActor['role'] = 'member'
): TeamSceneActor => ({
  key,
  role,
  name: key,
  characterKey: null,
  ...spot,
  facing: role === 'lead' ? -1 : 1,
  pose: 'idle',
  gait: 0,
  stride: 6,
  carrying: false,
  emote: null,
  jump: 0
})

type Box = { left: number; top: number; width: number; height: number }

/** Each sprite's box in scene pixels, in draw order, from the painter's translate/scale/drawImage. */
function spriteBoxes(calls: RecordedCall[]): Box[] {
  const boxes: Box[] = []
  calls.forEach((call, i) => {
    const image = call.args[0] as HTMLCanvasElement
    if (call.name !== 'drawImage' || calls[i - 2]?.name !== 'translate') {
      return
    }
    const [x, y] = calls[i - 2]!.args as number[]
    const facing = Math.sign(calls[i - 1]!.args[0] as number)
    const left = x / PIXEL - (facing < 0 ? image.width : 0)
    boxes.push({
      left,
      top: y / PIXEL,
      width: image.width,
      height: image.height
    })
  })
  return boxes
}

const covers = (box: Box, col: number, row: number): boolean =>
  col >= box.left && col < box.left + box.width && row >= box.top && row < box.top + box.height

let offscreen: ReturnType<typeof recordingContext>[] = []
beforeEach(() => {
  offscreen = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    const r = recordingContext()
    offscreen.push(r)
    return r.g
  })
})
afterEach(() => vi.restoreAllMocks())

// ORCA-1393: at the 219 px panel the front row stood on the back row's feet and hid its members.
describe('Pixel with a lead and seven members', () => {
  it.each([219, 349])('shows every member head at a %i px panel', (width) => {
    const plan = seatPlanOf(Array.from({ length: 7 }, (_, i) => member(`m${i}`)))
    const actors = [
      actorAt('lead', LEAD_SPOT, 'lead'),
      ...plan.seats.map((seat) => actorAt(seat.key, seat.spot))
    ].sort((p, q) => p.depth - q.depth)
    const r = recordingContext()
    createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS }).paint(r.g, {
      width,
      height: 126,
      ratio: 1,
      t: 1,
      dt: 1 / 30,
      actors,
      effects: [],
      overflow: 0,
      stations: [],
      sites: [],
      trophies: []
    })
    const boxes = spriteBoxes(r.calls)
    // Why by height: a character is at least nine rows; the lead's pet is smaller.
    const figures = boxes.filter((b) => b.height >= 9)
    const hidden = boxes.flatMap((box, i) => {
      if (!figures.includes(box)) {
        return []
      }
      // Inside the outline: a neighbour may share an edge column.
      const cells = Array.from({ length: HEAD_ROWS }, (_, row) =>
        Array.from({ length: box.width - 2 }, (_, col) => [box.left + 1 + col, box.top + row])
      ).flat()
      const later = boxes.slice(i + 1)
      const covered = cells.filter(([c, row]) => later.some((b) => covers(b, c!, row!)))
      return covered.length > 0 ? [`at ${box.left},${box.top}: ${covered.length} head cells`] : []
    })
    expect(figures).toHaveLength(8)
    expect(hidden).toEqual([])
  })
})
