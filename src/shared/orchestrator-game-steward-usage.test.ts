import { describe, expect, it } from 'vitest'
import {
  gameStewardSavingsOf,
  parseGameStewardUsage,
  type GameStewardUsage,
  type GameStewardUsageRow
} from './orchestrator-game-steward-usage'
import { parseGameStewardDecision } from './orchestrator-game-member-steward'

const OPUS = 'claude-opus-5-5'
const SONNET = 'claude-sonnet-5-5'

const row = (over: Partial<GameStewardUsageRow> = {}): GameStewardUsageRow => ({
  phase: 'implement',
  model: OPUS,
  input: 100,
  output: 1_000,
  cacheRead: 50_000,
  cacheWrite: 2_000,
  usd: 0.5,
  baselineUsd: 0.5,
  ...over
})

const usage = (rows: GameStewardUsageRow[], over: Partial<GameStewardUsage> = {}) => ({
  usage: { login: 'api-key' as const, baseline: OPUS, rows, ...over }
})

describe('parseGameStewardUsage (ORCA-1387)', () => {
  it('reads the usage a steward decision carries', () => {
    const raw = { login: 'subscription', baseline: OPUS, rows: [row(), row({ phase: null })] }
    expect(parseGameStewardUsage(raw)).toEqual(raw)
  })

  it('drops a row it cannot read alone, and a usage with none left', () => {
    const raw = {
      login: 'api-key',
      baseline: OPUS,
      rows: [row({ phase: 'deploy' }), { ...row(), input: -1 }, { ...row(), usd: '1' }, row()]
    }
    expect(parseGameStewardUsage(raw)?.rows).toEqual([row()])
    expect(parseGameStewardUsage({ ...raw, rows: [row({ phase: 'deploy' })] })).toBeNull()
    expect(parseGameStewardUsage({ ...raw, login: 'team' })).toBeNull()
    expect(parseGameStewardUsage({ ...raw, baseline: 'a b\u001b[31m' })).toBeNull()
    expect(parseGameStewardUsage(undefined)).toBeNull()
  })

  it('a decision keeps its usage, and an older one without it still reads', () => {
    const decision = {
      at: 1,
      moment: 'pr-ci',
      phase: 'pr-ci',
      from: { model: OPUS, effort: 'high' },
      to: { model: SONNET, effort: 'low' },
      applied: true,
      source: 'plan',
      why: 'watch CI'
    }
    const kept = { login: 'api-key', baseline: OPUS, rows: [row()] }
    expect(parseGameStewardDecision({ ...decision, usage: kept })?.usage).toEqual(kept)
    expect(parseGameStewardDecision(decision)).not.toHaveProperty('usage')
  })
})

describe('gameStewardSavingsOf (ORCA-1387)', () => {
  it('sums usage by phase in plan order, against the launch-model baseline', () => {
    const savings = gameStewardSavingsOf([
      usage([row({ phase: 'pr-ci', model: SONNET, usd: 0.1, baselineUsd: 0.3 })]),
      {},
      usage([row(), row({ phase: 'map', model: SONNET, usd: 0.2, baselineUsd: 0.4 })]),
      usage([row({ phase: 'pr-ci', usd: 0.05, baselineUsd: 0.05 })])
    ])
    expect(savings?.phases.map((one) => [one.phase, one.models])).toEqual([
      ['map', [SONNET]],
      ['implement', [OPUS]],
      ['pr-ci', [SONNET, OPUS]]
    ])
    expect(savings?.phases[2]).toMatchObject({ input: 200, output: 2_000, cacheWrite: 4_000 })
    expect(savings?.phases[2].usd).toBeCloseTo(0.15, 9)
    expect(savings?.phases[2].baselineUsd).toBeCloseTo(0.35, 9)
    expect(savings?.total).toMatchObject({ input: 400, output: 4_000, cacheRead: 200_000 })
    expect(savings?.total.usd).toBeCloseTo(0.85, 9)
    expect(savings?.total.baselineUsd).toBeCloseTo(1.25, 9)
    expect(savings).toMatchObject({ isPaid: true, baselines: [OPUS] })
  })

  it('a subscription anywhere shows plan usage; an unpriced row leaves its phase and the total unpriced', () => {
    const savings = gameStewardSavingsOf([
      usage([row()], { login: 'subscription' }),
      usage([row({ phase: null, usd: null })], { baseline: SONNET })
    ])
    expect(savings).toMatchObject({ isPaid: false, baselines: [OPUS, SONNET] })
    expect(savings?.phases.map((one) => [one.phase, one.usd])).toEqual([
      ['implement', 0.5],
      [null, null]
    ])
    expect(savings?.total.usd).toBeNull()
  })

  it('is null when no decision carried usage', () => {
    expect(gameStewardSavingsOf([{}, {}])).toBeNull()
    expect(gameStewardSavingsOf([])).toBeNull()
  })
})
