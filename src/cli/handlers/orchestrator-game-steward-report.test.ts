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
    expect(printed[0]).toBe(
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

  it('refuses no ticket, and names an older Orca that keeps no steward log', async () => {
    await expect(report(fakeClient({}).client, [])).rejects.toThrow(
      'orca game steward-report <ticket>'
    )
    const old = fakeClient(new RuntimeClientError('method_not_found', 'x'))
    await expect(report(old.client, [['ticket', 'ORCA-7']])).rejects.toThrow(
      'does not keep game steward logs yet'
    )
  })
})
