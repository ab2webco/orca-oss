import { describe, expect, it } from 'vitest'
import type { GameStewardRework } from './orchestrator-game-steward-outcome'
import { gameStewardRunsOf, type GameStewardLogDecision } from './orchestrator-game-steward-runs'
import type { GameStewardUsageRow } from './orchestrator-game-steward-usage'

const OPUS = 'claude-opus-5-5'
const SONNET = 'claude-sonnet-5-5'
const LAUNCH = { model: OPUS, effort: 'xhigh' }

const decision = (
  at: number,
  phase: string | null,
  to: { model: string; effort: string },
  over: Partial<GameStewardLogDecision> = {}
): GameStewardLogDecision => ({
  at,
  moment: 'edit',
  phase,
  from: LAUNCH,
  to,
  applied: true,
  source: 'default',
  why: 'w',
  session: 's1',
  ...over
})

const row = (phase: string, usd: number | null): GameStewardUsageRow => ({
  phase,
  model: OPUS,
  input: 1,
  output: 1,
  cacheRead: 1,
  cacheWrite: 1,
  usd,
  baselineUsd: usd === null ? null : usd * 2
})

const usage = (...rows: GameStewardUsageRow[]) => ({
  usage: { login: 'api-key' as const, baseline: OPUS, rows }
})

const rework = (at: number): GameStewardRework => ({
  at,
  kind: 'ci-red',
  url: 'u',
  ref: null
})

const brief = (runs: ReturnType<typeof gameStewardRunsOf>) =>
  runs.map((run) => ({
    phase: run.phase,
    pick: `${run.pick.model}/${run.pick.effort}`,
    lowered: run.lowered,
    reworks: run.reworks.map((one) => one.at)
  }))

describe('gameStewardRunsOf (ORCA-1605)', () => {
  it('splits a session into phase runs and marks a pick below its launch pick as lowered', () => {
    const runs = gameStewardRunsOf(
      [
        decision(1, 'map', { model: OPUS, effort: 'medium' }),
        decision(2, 'implement', { model: OPUS, effort: 'xhigh' }),
        decision(3, 'implement', { model: OPUS, effort: 'high' }),
        decision(4, 'pr-ci', { model: SONNET, effort: 'low' })
      ],
      []
    )
    expect(brief(runs)).toEqual([
      {
        phase: 'map',
        pick: `${OPUS}/medium`,
        lowered: { model: false, effort: true },
        reworks: []
      },
      {
        phase: 'implement',
        pick: `${OPUS}/high`,
        lowered: { model: false, effort: true },
        reworks: []
      },
      {
        phase: 'pr-ci',
        pick: `${SONNET}/low`,
        lowered: { model: true, effort: true },
        reworks: []
      }
    ])
  })

  // Why: a held switch is not served, so the member kept working on the pick it had.
  it('counts a held switch as the pick it kept', () => {
    const held = decision(1, 'pr-ci', { model: SONNET, effort: 'low' }, { applied: false })
    expect(brief(gameStewardRunsOf([held], []))[0]?.lowered).toEqual({
      model: false,
      effort: false
    })
  })

  it("adds a phase's usage, which later decisions carry, to the run before them", () => {
    const runs = gameStewardRunsOf(
      [
        decision(1, 'implement', LAUNCH),
        decision(2, 'pr-ci', { model: SONNET, effort: 'low' }, usage(row('implement', 1))),
        decision(3, 'implement', LAUNCH, usage(row('pr-ci', 0.25), row('implement', 0.5))),
        decision(4, 'pr-ci', LAUNCH, usage(row('implement', null)))
      ],
      []
    )
    expect(runs.map((run) => [run.phase, run.usd, run.baselineUsd])).toEqual([
      ['implement', 1.5, 3],
      ['pr-ci', 0.25, 0.5],
      ['implement', null, null],
      ['pr-ci', 0, 0]
    ])
  })

  it('gives a rework to the runs since the rework before it, across sessions', () => {
    const runs = gameStewardRunsOf(
      [
        decision(1, 'implement', LAUNCH),
        decision(2, 'pr-ci', { model: SONNET, effort: 'low' }),
        decision(5, 'test-fix', LAUNCH, { session: 's2', from: LAUNCH }),
        decision(6, 'pr-ci', { model: SONNET, effort: 'low' }, { session: 's2' })
      ],
      [rework(3), rework(3), rework(4), rework(7)]
    )
    expect(brief(runs).map((run) => [run.phase, run.reworks])).toEqual([
      ['implement', [3, 3]],
      ['pr-ci', [3, 3, 4]],
      ['test-fix', [7]],
      ['pr-ci', [7]]
    ])
  })

  it('ignores a decision before any phase and a rework before any run', () => {
    const runs = gameStewardRunsOf(
      [decision(1, null, LAUNCH), decision(5, 'implement', LAUNCH)],
      [rework(2)]
    )
    expect(brief(runs)).toEqual([
      {
        phase: 'implement',
        pick: `${OPUS}/xhigh`,
        lowered: { model: false, effort: false },
        reworks: []
      }
    ])
  })
})
