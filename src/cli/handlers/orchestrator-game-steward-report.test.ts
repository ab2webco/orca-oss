import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ORCHESTRATOR_GAME_STEWARD_REPORT_HANDLERS,
  formatGameStewardReport
} from './orchestrator-game-steward-report'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import type { GameStewardUsageRow } from '../../shared/orchestrator-game-steward-usage'

const OPUS = 'claude-opus-5-5'
const SONNET = 'claude-sonnet-5-5'

const row = (over: Partial<GameStewardUsageRow>): GameStewardUsageRow => ({
  phase: 'implement',
  model: OPUS,
  input: 1_200,
  output: 30_000,
  cacheRead: 2_400_000,
  cacheWrite: 90_000,
  usd: 2,
  baselineUsd: 2,
  ...over
})

const entry = (at: number, login: string, rows: GameStewardUsageRow[]) => ({
  at,
  moment: 'pr-ci',
  phase: 'pr-ci',
  from: { model: OPUS, effort: 'high' },
  to: { model: SONNET, effort: 'low' },
  applied: true,
  source: 'plan',
  why: 'watch CI',
  session: 's1',
  usage: { login, baseline: OPUS, rows }
})

function fakeClient(answer: unknown) {
  const calls: [string, Record<string, unknown>][] = []
  const client = {
    call: async (method: string, params: Record<string, unknown>) => {
      calls.push([method, params])
      if (answer instanceof Error) {
        throw answer
      }
      return { ok: true, result: answer }
    }
  } as unknown as RuntimeClient
  return { client, calls }
}

const report = (client: RuntimeClient, flags: [string, string][], json = false) =>
  ORCHESTRATOR_GAME_STEWARD_REPORT_HANDLERS['game steward-report']({
    flags: new Map(flags),
    client,
    cwd: '/r',
    json
  })

let printed: string[]
beforeEach(() => {
  printed = []
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => {
    printed.push(String(line))
  })
})
afterEach(() => vi.restoreAllMocks())

const paid = [
  entry(1, 'api-key', [row({}), row({ phase: 'map', model: SONNET, usd: 0.5, baselineUsd: 1 })]),
  entry(2, 'api-key', [row({ phase: 'pr-ci', model: SONNET, usd: 0.25, baselineUsd: 1 })])
]

describe('orca game steward-report (ORCA-1387)', () => {
  it("prints the member's usage by phase and the dollars saved against the launch model", async () => {
    const { client, calls } = fakeClient({ ticket: 'ORCA-7', entries: paid })
    await report(client, [['ticket', 'orca-7']])
    expect(calls).toEqual([['game.stewardLog', expect.objectContaining({ ticket: 'ORCA-7' })]])
    const lines = printed[0].split('\n')
    expect(lines[0]).toBe(
      "ORCA-7 · the member's usage by phase (estimated) · baseline: Opus 5.5, the launch model"
    )
    expect(lines[1]).toMatch(
      /^ {2}map {8}Sonnet 5\.5 · in 1k · out 30k · cache 2\.4M read, 90k written · \$0\.50 against \$1\.00: saved \$0\.50 \(50 %\)$/
    )
    expect(lines[2]).toContain('implement  Opus 5.5 · ')
    expect(lines[2]).toContain('$2.00 against $2.00: saved $0.00 (0 %)')
    expect(lines[4]).toContain('total      in 4k · out 90k · cache 7.2M read, 270k written')
    expect(lines[4]).toContain('$2.75 against $4.00: saved $1.25 (31 %)')
    expect(lines[5]).toContain("Estimated from the steward's price table.")
  })

  it('a subscription shows the share of plan usage, never dollars', async () => {
    const entries = [entry(1, 'subscription', [row({ usd: 1, baselineUsd: 4 })])]
    const { client } = fakeClient({ ticket: 'ORCA-7', entries })
    await report(client, [['ticket', 'ORCA-7']])
    expect(printed[0]).toContain('75 % less plan usage than the baseline')
    expect(printed[0]).toContain('about 75 % less plan usage than the baseline alone')
    expect(printed[0]).toContain('A subscription pays no per-token price')
    expect(printed[0]).not.toContain('$')
  })

  it('names a raise that cost more, and a phase it could not price', () => {
    const text = formatGameStewardReport({
      ticket: 'ORCA-7',
      savings: {
        isPaid: true,
        baselines: [SONNET],
        phases: [
          { ...row({ usd: 3, baselineUsd: 2 }), phase: 'implement', models: [OPUS] },
          { ...row({ usd: null }), phase: null, models: ['claude-next-9'] }
        ],
        total: { ...row({ usd: null }) }
      }
    })
    expect(text).toContain('$3.00 against $2.00: cost $1.00 more (50 %)')
    expect(text).toContain('none       Next 9 · ')
    expect(text).toContain('not priced: a model is missing from the price table')
  })

  it('says so when no decision carried usage, and prints the totals as JSON', async () => {
    const { client } = fakeClient({ ticket: 'ORCA-7', entries: [{ ...paid[0], usage: undefined }] })
    await report(client, [['ticket', 'ORCA-7']])
    expect(printed[0].split('\n')[0]).toBe(
      "No steward decision for ORCA-7 in this project carried the member's usage yet."
    )
    const json = fakeClient({ ticket: 'ORCA-7', entries: paid })
    await report(json.client, [['ticket', 'ORCA-7']], true)
    const result = JSON.parse(printed[1]).result
    expect(result.ticket).toBe('ORCA-7')
    expect(result.savings.total.baselineUsd).toBe(4)
    expect(result.savings.phases.map((one: { phase: string }) => one.phase)).toEqual([
      'map',
      'implement',
      'pr-ci'
    ])
  })

  it('refuses a ticket that is not one, and names an older Orca that keeps no steward log', async () => {
    await expect(report(fakeClient({}).client, [['ticket', '../x']])).rejects.toThrow(
      'orca game steward-report [<ticket>]'
    )
    const old = fakeClient(new RuntimeClientError('method_not_found', 'x'))
    await expect(report(old.client, [['ticket', 'ORCA-7']])).rejects.toThrow(
      'does not keep game steward logs yet'
    )
    await expect(report(old.client, [])).rejects.toThrow(
      'does not keep game steward outcome summaries yet'
    )
  })
})

const RED = 'aaaaaaa1bbbb'
const decision = (at: number, phase: string, model: string, effort: string) => ({
  ...entry(at, 'api-key', [row({ phase: 'implement', usd: 1, baselineUsd: 1 })]),
  moment: 'edit',
  phase,
  from: { model: OPUS, effort: 'xhigh' },
  to: { model, effort },
  usage: undefined
})
const outcome = (at: number, state: string, redHeads: string[]) => ({
  at,
  url: 'https://github.com/o/r/pull/7',
  state,
  redHeads,
  headSha: null,
  changesRequested: false,
  comments: 0,
  reopens: 0
})

describe('orca game steward-report phase runs and project summary (ORCA-1605)', () => {
  it("lists a ticket's phase runs, what each lowered, and the rework that followed", async () => {
    const entries = [
      decision(Date.UTC(2026, 11, 7, 9, 0), 'implement', OPUS, 'high'),
      decision(Date.UTC(2026, 11, 7, 9, 30), 'pr-ci', SONNET, 'low'),
      decision(Date.UTC(2026, 11, 7, 10, 30), 'test-fix', OPUS, 'xhigh')
    ]
    const outcomes = [
      outcome(Date.UTC(2026, 11, 7, 10, 0), 'open', [RED]),
      outcome(Date.UTC(2026, 11, 7, 11, 0), 'merged', [RED])
    ]
    const { client } = fakeClient({ ticket: 'ORCA-7', entries, outcomes })
    await report(client, [['ticket', 'ORCA-7']])
    const lines = printed[0].split('\n')
    const at = lines.indexOf(
      "ORCA-7 · phase runs (UTC) and the rework that followed, against each session's launch pick"
    )
    expect(lines.slice(at + 1)).toEqual([
      '  12-07 09:00  implement  Opus 5.5 · high (lowered: effort) · then CI red at aaaaaaa1bb',
      '  12-07 09:30  pr-ci      Sonnet 5.5 · low (lowered: model, effort) · then CI red at aaaaaaa1bb',
      '  12-07 10:30  test-fix   Opus 5.5 · xhigh · no rework'
    ])
  })

  it("says when an Orca kept no PR outcome, and the run's work is not settled", async () => {
    const entries = [decision(Date.UTC(2026, 11, 7, 9, 0), 'implement', OPUS, 'xhigh')]
    const { client } = fakeClient({ ticket: 'ORCA-7', entries })
    await report(client, [['ticket', 'ORCA-7']])
    expect(printed[0]).toContain('ORCA-7 · phase runs (UTC) · no PR outcome recorded yet')
    expect(printed[0]).toContain('  12-07 09:00  implement  Opus 5.5 · xhigh · no rework yet')
  })

  it("prints the project's rework rate per phase, lowered and kept, and its saving", async () => {
    const summary = {
      tickets: 3,
      settled: 2,
      from: Date.UTC(2026, 11, 1),
      to: Date.UTC(2026, 11, 7),
      isPaid: true,
      total: { ...row({ usd: 3, baselineUsd: 4 }) },
      phases: [
        {
          phase: 'implement',
          lowered: { runs: 0, reworked: 0 },
          kept: { runs: 2, reworked: 1 },
          cost: { ...row({ usd: 2, baselineUsd: 2 }) }
        },
        {
          phase: 'pr-ci',
          lowered: { runs: 4, reworked: 1 },
          kept: { runs: 0, reworked: 0 },
          cost: null
        }
      ]
    }
    const { client, calls } = fakeClient(summary)
    await report(client, [])
    expect(calls.map(([method]) => method)).toEqual(['game.stewardSummary'])
    const lines = printed[0].split('\n')
    expect(lines.slice(0, 4)).toEqual([
      'Steward outcome summary · 3 tickets, 2 with a merged or closed PR · 2026-12-01 to 2026-12-07',
      '  implement  lowered - · kept 1/2 reworked (50 %) · $2.00 against $2.00: saved $0.00 (0 %)',
      '  pr-ci      lowered 1/4 reworked (25 %) · kept - · no usage carried',
      '  total      $3.00 against $4.00: saved $1.00 (25 %)'
    ])
    const empty = fakeClient({ ...summary, tickets: 0, phases: [] })
    await report(empty.client, [])
    expect(printed[1]).toBe('No steward log in this project yet.')
  })
})
