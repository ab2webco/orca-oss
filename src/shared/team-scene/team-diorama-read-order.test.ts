import { describe, expect, it } from 'vitest'
import { teamDioramaLayoutOf, type DioramaMachine } from './team-diorama-layout'
import type { DioramaPace } from './team-diorama-lead-round'
import { dioramaReadHarness, type DioramaReadTeam } from './team-diorama-read-test-harness'

// ORCA-1692 review F3 (d2655cf): the steward's visit ended is dropped at the next read, and the
// lead's round, which still waited on the pier for that visit's boat, moved it on at once.
const machine = (key: string, over: Partial<DioramaMachine> = {}): DioramaMachine => ({
  key,
  name: key,
  home: false,
  reachable: true,
  members: [],
  cap: 2,
  taken: 0,
  ...over
})
const layout = teamDioramaLayoutOf([
  machine('', { home: true, members: ['a', 'b'], cap: null }),
  machine('m2', { members: ['x', 'y'] }),
  machine('m3', { members: ['p', 'q'] })
])
const KEYS = ['a', 'b', 'x', 'y', 'p', 'q']
const post: [number, number] = [-3.6, 4.6]
const move = { at: 1, lift: 'raise', to: 'Opus', moment: 'editing' } as const

describe("the Figures lead waiting on the pier for the steward's boat", () => {
  it.each(['normal', 'fast'] as DioramaPace[])(
    'stays put at every read once the visit it waited on is over (%s)',
    (pace) => {
      const scene = dioramaReadHarness({ layout, keys: KEYS, pace, post })
      const team: DioramaReadTeam = { asker: null, states: {}, moves: {} }
      scene.read(team, -1)
      scene.read({ ...team, moves: { x: move } }, 0)
      const asks = { asker: 'y', states: {}, moves: { x: move } }
      scene.read(asks, 2)
      const arrives = scene.lead().steps.at(-1)!.start
      const visitEnds = Math.max(...scene.steward.visits.map((v) => v.end ?? v.start))
      // The case the review measured: the lead still on its way once the visit is over.
      expect(arrives).toBeGreaterThan(visitEnds + 1)
      const moved: string[] = []
      for (let t = 2.5; t < arrives + 5; t += 0.5) {
        const { was, is } = scene.read(asks, t)
        if (Math.hypot(is[0] - was[0], is[1] - was[1]) > 1e-6) {
          moved.push(
            `${t}: ${was.map((v) => v.toFixed(2)).join()} then ${is.map((v) => v.toFixed(2)).join()}`
          )
        }
      }
      expect(scene.steward.visits).toEqual([])
      expect(moved).toEqual([])
    }
  )
})
