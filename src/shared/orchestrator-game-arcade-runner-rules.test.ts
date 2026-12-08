import { describe, expect, it } from 'vitest'

import {
  ORCHESTRATOR_GAME_ARCADE_RUNNER,
  parseOrchestratorGameArcade,
  type OrchestratorGameArcadeRunner
} from './orchestrator-game-arcade-file'
import {
  courseGroupOf,
  HERO_BODY,
  JUMP_BUFFER_MS,
  RUNNER_CEILING,
  RUNNER_LEVEL_MS,
  runnerAirtimeOf,
  runnerLevelOf
} from './orchestrator-game-arcade-runner-flight'
import {
  HERO_HITBOX,
  runnerHeightOf,
  runnerOf,
  runnerStartOf,
  runnerStepOf,
  type Runner,
  type RunnerShape,
  type RunnerState
} from './orchestrator-game-arcade-runner-rules'

// Ported from the orca-game mod's runner specs when ORCA-1635 removed the mod's copy: they were
// the only tests of the runner the Team panel's arcade plays.

const parsed = parseOrchestratorGameArcade(ORCHESTRATOR_GAME_ARCADE_RUNNER)
if (!parsed.ok || parsed.game.engine !== 'runner') {
  throw new Error('the built-in runner does not parse')
}
const GAME: OrchestratorGameArcadeRunner = parsed.game

// The tallest and widest a scene obstacle gets, and the built-in rock.
const WIDEST: RunnerShape = { heights: [4, 4, 4, 4, 4], weight: 1 }
const ROCK: RunnerShape = { heights: [2, 3, 3, 2], weight: 0.35 }
const SHAPES = [WIDEST, ROCK]
const RUNNER = runnerOf(GAME, SHAPES)
const widthOf = (shape: number): number => SHAPES[shape]!.heights.length

const run = (state: RunnerState, ms: number, step = 1000 / 12): RunnerState => {
  let at = state
  for (let i = Math.round(ms / step); i > 0; i -= 1) {
    at = runnerStepOf(RUNNER, at, step, false)
  }
  return at
}

describe('the runner', () => {
  it('moves at its start speed and ramps up to its max, by time and not by frame count', () => {
    const start = runnerStartOf(RUNNER, 1)
    const coarse = run(start, 1000, 100)
    expect(coarse.distance).toBeCloseTo(GAME.speed.start, 0)
    const fine = run(start, 1000, 1000 / 15)
    expect(fine.distance).toBeCloseTo(coarse.distance, 0)
    const late = { ...start, ms: 10 * 60_000 }
    expect(runnerStepOf(RUNNER, late, 100, false).speed).toBe(GAME.speed.max)
  })

  it('takes off at the press, peaks at its rows in pixels and lands after its airtime', () => {
    const jumped = runnerStepOf(RUNNER, runnerStartOf(RUNNER, 1), 0, true)
    expect(jumped.air?.ms).toBe(0)
    const airtime = runnerAirtimeOf(GAME, jumped.speed)
    const peak = run(jumped, airtime / 2, airtime / 10)
    expect(runnerHeightOf(RUNNER, peak)).toBeCloseTo(GAME.jump.rows * 2, 5)
    const landed = run(peak, airtime / 2 + 50, 25)
    expect(landed.air).toBeUndefined()
    expect(runnerHeightOf(RUNNER, landed)).toBe(0)
  })

  it('jumps farther in columns but for less time as the run speeds up', () => {
    const { start, max } = GAME.speed
    const slow = runnerAirtimeOf(GAME, start)
    const fast = runnerAirtimeOf(GAME, max)
    expect(slow).toBe(GAME.jump.ms)
    expect(fast).toBeLessThan(slow)
    expect(fast * max).toBeGreaterThan(slow * start)
  })

  it('jumps once more in the air, never above its ceiling, and only once until it lands', () => {
    const jumped = runnerStepOf(RUNNER, runnerStartOf(RUNNER, 1), 0, true)
    const airtime = runnerAirtimeOf(GAME, jumped.speed)
    const top = run(jumped, airtime / 2, airtime / 10)
    const again = runnerStepOf(RUNNER, top, 0, true)
    expect(again.hasAirJump).toBe(false)
    let highest = 0
    let state = again
    for (let i = 0; i < 40 && state.air !== undefined; i += 1) {
      state = runnerStepOf(RUNNER, state, 25, i === 5)
      highest = Math.max(highest, runnerHeightOf(RUNNER, state))
    }
    const peak = GAME.jump.rows * 2
    expect(highest).toBeGreaterThan(peak)
    expect(highest).toBeLessThanOrEqual(peak * RUNNER_CEILING + 1e-9)
    expect(state.air).toBeUndefined()
    expect(state.hasAirJump).toBe(true)
  })

  it('keeps a press that comes just before touchdown and takes off again as it lands', () => {
    const jumped = runnerStepOf(RUNNER, runnerStartOf(RUNNER, 1), 0, true)
    const airtime = runnerAirtimeOf(GAME, jumped.speed)
    const late = run(jumped, airtime - JUMP_BUFFER_MS / 2, 10)
    const pressed = runnerStepOf(RUNNER, late, 0, true)
    expect(pressed.isBuffered).toBe(true)
    expect(pressed.hasAirJump).toBe(true)
    const bounced = run(pressed, JUMP_BUFFER_MS, 10)
    expect(bounced.air).toBeDefined()
    expect(bounced.isBuffered).toBe(false)
    expect(runnerHeightOf(RUNNER, bounced)).toBeGreaterThan(0)
  })

  it('spawns obstacles ahead with gaps inside the difficulty range, the same for the same seed', () => {
    const a = run(runnerStartOf(RUNNER, 7), 0)
    expect(a.obstacles.length).toBeGreaterThan(2)
    for (let i = 1; i < a.obstacles.length; i += 1) {
      const before = a.obstacles[i - 1]!
      const gap = a.obstacles[i]!.x - before.x - widthOf(before.shape)
      expect(gap).toBeGreaterThanOrEqual(GAME.difficulty.minGap)
      expect(gap).toBeLessThanOrEqual(GAME.difficulty.maxGap)
    }
    expect(runnerStartOf(RUNNER, 7).obstacles).toEqual(a.obstacles)
    expect(runnerStartOf(RUNNER, 8).obstacles).not.toEqual(a.obstacles)
  })

  it('ends the run when the hero runs into an obstacle, and scores the distance until then', () => {
    let state = runnerStartOf(RUNNER, 3)
    for (let i = 0; i < 2000 && !state.isOver; i += 1) {
      state = runnerStepOf(RUNNER, state, 1000 / 12, false)
    }
    expect(state.isOver).toBe(true)
    const first = state.obstacles.find(
      (one) => one.x + widthOf(one.shape) > state.distance + HERO_HITBOX.left
    )
    expect(first!.x - state.distance).toBeLessThan(HERO_HITBOX.left + HERO_HITBOX.width)
    expect(state.score).toBeGreaterThan(0)
    expect(runnerStepOf(RUNNER, state, 1000, true)).toBe(state)
  })

  it('never runs farther than a short step when a frame comes late', () => {
    const start = runnerStartOf(RUNNER, 1)
    expect(runnerStepOf(RUNNER, start, 60_000, false).distance).toBeLessThan(GAME.speed.start)
  })
})

// Whether a person can actually clear what the generator spawns: one press, swept over every moment.

const TICK_MS = 1000 / GAME.fps
const SWEEP_MS = 5
const MIN_WINDOW_MS = 150
const AHEAD = 40
// Every width a scene obstacle can take at the tallest height, and the rock.
const FAIR_SHAPES: RunnerShape[] = [
  ...[1, 2, 3, 4, 5].map((columns) => ({ heights: Array(columns).fill(4), weight: 1 })),
  ROCK
]
const FAIR = runnerOf(GAME, FAIR_SHAPES)
const { start, max, rampPerMinute } = GAME.speed
const MS_AT_MAX = ((max - start) / rampPerMinute) * 60_000
const RAMP = [0, MS_AT_MAX / 4, MS_AT_MAX / 2, (3 * MS_AT_MAX) / 4, MS_AT_MAX + 1]

/** One obstacle ahead on an empty road, with the run's clock at `ms`. */
const roadOf = (runner: Runner, shape: number, ms: number): RunnerState => {
  const base = runnerStartOf(runner, 1)
  return { ...base, ms, nextAt: Number.MAX_SAFE_INTEGER, obstacles: [{ x: AHEAD, shape }] }
}

/** Steps at the loop's frame rate, plus the press's own step at `pressMs`; true when it clears. */
const clearsWith = (runner: Runner, road: RunnerState, pressMs: number): boolean => {
  const width = runner.shapes[road.obstacles[0]!.shape]!.heights.length
  let state = road
  let at = 0
  let isPressed = false
  for (let frame = 1; frame < 400 && !state.isOver; frame += 1) {
    const next = frame * TICK_MS
    if (!isPressed && pressMs < next) {
      state = runnerStepOf(runner, state, pressMs - at, true)
      at = pressMs
      isPressed = true
    }
    state = runnerStepOf(runner, state, next - at, false)
    at = next
    if (state.distance + HERO_HITBOX.left > AHEAD + width + 1 && isPressed) {
      return !state.isOver
    }
  }
  return false
}

/** The longest run of press moments, in ms, that clear the obstacle. */
const windowOf = (runner: Runner, road: RunnerState): number => {
  let best = 0
  let streak = 0
  for (let pressMs = 0; pressMs < (AHEAD / start) * 1000; pressMs += SWEEP_MS) {
    streak = clearsWith(runner, road, pressMs) ? streak + SWEEP_MS : 0
    best = Math.max(best, streak)
  }
  return best
}

/** A player who aims each jump's peak at an obstacle's middle, `jitterMs` off the moment. */
const playOf = (seed: number, jitterMs: number, playMs: number): RunnerState => {
  let state = runnerStartOf(FAIR, seed)
  let aimed = -Infinity
  while (state.ms < playMs && !state.isOver) {
    const hero = state.distance + HERO_HITBOX.left + HERO_HITBOX.width / 2
    const next = state.obstacles.find((one) => one.x > aimed && one.x + 2 > hero - 1)
    const width = next === undefined ? 0 : FAIR.shapes[next.shape]!.heights.length
    const lead = (runnerAirtimeOf(GAME, state.speed) * state.speed) / 2000
    const pressMs =
      next === undefined
        ? Infinity
        : ((next.x + width / 2 - hero - lead) / state.speed) * 1000 + jitterMs
    if (next !== undefined && pressMs < TICK_MS) {
      state = runnerStepOf(FAIR, state, Math.max(0, pressMs), true)
      state = runnerStepOf(FAIR, state, TICK_MS - Math.max(0, pressMs), false)
      aimed = next.x
    } else {
      state = runnerStepOf(FAIR, state, TICK_MS, false)
    }
  }
  return state
}

describe('a fair runner', () => {
  it(`leaves at least ${MIN_WINDOW_MS} ms to time a jump over every obstacle, at every speed`, () => {
    const short: string[] = []
    FAIR_SHAPES.forEach((shape, index) => {
      for (const ms of RAMP) {
        const window = windowOf(FAIR, roadOf(FAIR, index, ms))
        if (window < MIN_WINDOW_MS) {
          short.push(`[${shape.heights.join(',')}] at ${Math.round(ms / 1000)} s: ${window} ms`)
        }
      }
    })
    expect(short).toEqual([])
  })

  it('lets a player who misses each moment by 70 ms run past the last level', () => {
    const levels = Math.ceil(MS_AT_MAX / RUNNER_LEVEL_MS) + 1
    for (const seed of [1, 2, 3, 4]) {
      for (const jitterMs of [-70, 0, 70]) {
        const end = playOf(seed, jitterMs, (levels + 1) * RUNNER_LEVEL_MS)
        expect(end.isOver, `seed ${seed} off by ${jitterMs} ms, at ${Math.round(end.ms)} ms`).toBe(
          false
        )
        expect(end.level).toBeGreaterThan(levels)
      }
    }
  })
})

describe('a course', () => {
  const shapes = { shapes: FAIR_SHAPES, total: FAIR.totalWeight }
  const groupsAt = (level: number) =>
    Array.from({ length: 300 }, (_, n) =>
      courseGroupOf(GAME, shapes, 9, n, 0, (level - 1) * RUNNER_LEVEL_MS)
    )
  const gapOf = (group: ReturnType<typeof courseGroupOf>) => {
    const last = group.obstacles.at(-1)!
    return group.end - last.x - FAIR_SHAPES[last.shape]!.heights.length
  }

  it('comes as single obstacles at first, then in pairs and threes with closer gaps', () => {
    const first = groupsAt(1)
    const late = groupsAt(8)
    expect(first.every((one) => one.obstacles.length === 1)).toBe(true)
    expect(late.some((one) => one.obstacles.length === 2)).toBe(true)
    expect(late.some((one) => one.obstacles.length === 3)).toBe(true)
    const mean = (all: typeof first) => all.reduce((sum, one) => sum + gapOf(one), 0) / all.length
    expect(mean(late)).toBeLessThan(mean(first) - 5)
    expect(runnerLevelOf(RUNNER_LEVEL_MS * 3 + 1)).toBe(4)
  })

  it('lays coins over some jumps, and high ones only an air jump reaches after the first level', () => {
    const peak = GAME.jump.rows * 2
    expect(groupsAt(1).some((one) => one.coins.length > 0)).toBe(true)
    expect(
      groupsAt(1)
        .flatMap((one) => one.coins)
        .every((coin) => coin.h <= peak + 4)
    ).toBe(true)
    expect(groupsAt(3).some((one) => one.coins.some((coin) => coin.h >= peak + HERO_BODY))).toBe(
      true
    )
  })

  it('leaves a high coin to the air jump: a ground jump passes under it wherever it lies', () => {
    const high = GAME.jump.rows * 2 + HERO_BODY
    const takenWith = (isAirJump: boolean) =>
      Array.from({ length: 30 }, (_, x) => {
        const road = { ...roadOf(FAIR, 0, 0), obstacles: [], coins: [{ x: 12 + x, h: high }] }
        let state = runnerStepOf(FAIR, road, 0, true)
        for (let i = 0; i < 40; i += 1) {
          state = runnerStepOf(FAIR, state, 25, isAirJump && i === 14)
        }
        return state.combo
      }).some((combo) => combo > 0)
    expect(takenWith(false)).toBe(false)
    expect(takenWith(true)).toBe(true)
  })
})
