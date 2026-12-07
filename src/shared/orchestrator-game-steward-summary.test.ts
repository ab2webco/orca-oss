import { describe, expect, it } from 'vitest'
import type { GameStewardOutcome } from './orchestrator-game-steward-outcome'
import type { GameStewardLogDecision } from './orchestrator-game-steward-runs'
import {
  gameStewardProjectSummaryOf,
  type GameStewardTicketLog
} from './orchestrator-game-steward-summary'

const OPUS = 'claude-opus-5-5'
const SONNET = 'claude-sonnet-5-5'

const decision = (
  at: number,
  phase: string,
  model: string,
  usd = 0,
  baselineUsd = usd
): GameStewardLogDecision => ({
  at,
  moment: 'edit',
  phase,
  from: { model: OPUS, effort: 'high' },
  to: { model, effort: 'high' },
  applied: true,
  source: 'default',
  why: 'w',
  session: 's1',
  usage: {
    login: 'api-key',
    baseline: OPUS,
    rows: [
      {
        phase: 'implement',
        model: OPUS,
        input: 1,
        output: 1,
        cacheRead: 1,
        cacheWrite: 1,
        usd,
        baselineUsd
      }
    ]
  }
})

const outcome = (at: number, state: GameStewardOutcome['state'], redHeads: string[] = []) => ({
  at,
  url: 'https://github.com/o/r/pull/1',
  state,
  redHeads,
  headSha: null,
  changesRequested: false,
  comments: 0,
  reopens: 0
})

const ticket = (
  name: string,
  entries: GameStewardLogDecision[],
  outcomes: GameStewardOutcome[]
): GameStewardTicketLog => ({ ticket: name, entries, outcomes })

describe('gameStewardProjectSummaryOf (ORCA-1605)', () => {
  it('counts lowered and kept runs per phase, with rework, on settled tickets only', () => {
    const summary = gameStewardProjectSummaryOf([
      ticket(
        'ORCA-1',
        [decision(1, 'implement', OPUS, 1), decision(2, 'pr-ci', SONNET, 1, 2)],
        [outcome(3, 'open', ['aaaaaaa1']), outcome(9, 'merged', ['aaaaaaa1'])]
      ),
      ticket(
        'ORCA-2',
        [decision(10, 'implement', OPUS), decision(11, 'pr-ci', SONNET)],
        [outcome(12, 'closed')]
      ),
      // Why left out of rework: an open PR may still go red.
      ticket('ORCA-3', [decision(20, 'pr-ci', SONNET, 1)], [outcome(21, 'open')])
    ])
    expect(summary).toMatchObject({ tickets: 3, settled: 2, from: 1, to: 20, isPaid: true })
    expect(summary.phases.map(({ phase, lowered, kept }) => ({ phase, lowered, kept }))).toEqual([
      { phase: 'implement', lowered: { runs: 0, reworked: 0 }, kept: { runs: 2, reworked: 1 } },
      { phase: 'pr-ci', lowered: { runs: 2, reworked: 1 }, kept: { runs: 0, reworked: 0 } }
    ])
    expect(summary.total).toMatchObject({ usd: 3, baselineUsd: 4 })
    expect(summary.phases[0]?.cost).toMatchObject({ usd: 3, baselineUsd: 4 })
  })

  it('names a ticket with no PR outcome yet as not settled', () => {
    const summary = gameStewardProjectSummaryOf([
      ticket('ORCA-1', [decision(1, 'implement', OPUS)], [])
    ])
    expect(summary.settled).toBe(0)
    expect(summary.phases[0]?.kept).toEqual({ runs: 0, reworked: 0 })
  })

  it('reads an empty project', () => {
    expect(gameStewardProjectSummaryOf([])).toEqual({
      tickets: 0,
      settled: 0,
      from: null,
      to: null,
      isPaid: false,
      total: null,
      phases: []
    })
  })
})
