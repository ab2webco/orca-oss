import { describe, expect, it } from 'vitest'

import { stepTokensOf, stepUsdOf, stewardUsageWith } from '../hooks/steward-usage'

const OPUS = 'claude-opus-5-5'
const SONNET = 'claude-sonnet-5-5'
const step = {
  input_tokens: 1_000,
  output_tokens: 2_000,
  cache_read_input_tokens: 100_000,
  cache_creation_input_tokens: 10_000,
  ephemeral_1h_input_tokens: 4_000,
  ephemeral_5m_input_tokens: 6_000
}

describe('stepTokensOf (ORCA-1387)', () => {
  it('splits the cache writes by TTL', () => {
    expect(stepTokensOf(step)).toEqual({
      input: 1_000,
      output: 2_000,
      cacheRead: 100_000,
      write5m: 6_000,
      write1h: 4_000
    })
  })

  it('counts writes with no TTL split at 5 minutes, and reads no usage as none', () => {
    expect(stepTokensOf({ cache_creation_input_tokens: 500, output_tokens: -3 })).toEqual({
      input: 0,
      output: 0,
      cacheRead: 0,
      write5m: 500,
      write1h: 0
    })
    expect(stepTokensOf(null)).toBeNull()
    expect(stepTokensOf('usage')).toBeNull()
  })
})

describe('stepUsdOf (ORCA-1387)', () => {
  it("prices a step from the steward's one table, base input at a 5-minute write over 1.25", () => {
    const tokens = stepTokensOf(step)!
    // Opus 5.5: 1k × 4 + 100k × 0.2 + 6k × 5 + 4k × 8 + 2k × 20 = 126k micro-dollars.
    expect(stepUsdOf(OPUS, tokens)).toBeCloseTo(0.126, 9)
    // Sonnet 5.5 is half of it on every row.
    expect(stepUsdOf(SONNET, tokens)).toBeCloseTo(0.063, 9)
    expect(stepUsdOf('gpt-5', tokens)).toBeNull()
  })
})

describe('stewardUsageWith (ORCA-1387)', () => {
  it('adds steps of one phase and model into one row, priced at it and at the baseline', () => {
    const one = stewardUsageWith([], { phase: 'pr-ci', model: SONNET, baseline: OPUS, usage: step })
    const two = stewardUsageWith(one, {
      phase: 'pr-ci',
      model: SONNET,
      baseline: OPUS,
      usage: step
    })
    expect(two).toHaveLength(1)
    expect(two[0]).toMatchObject({
      phase: 'pr-ci',
      model: SONNET,
      input: 2_000,
      output: 4_000,
      cacheRead: 200_000,
      cacheWrite: 20_000
    })
    expect(two[0]?.usd).toBeCloseTo(0.126, 9)
    expect(two[0]?.baselineUsd).toBeCloseTo(0.252, 9)
  })

  it('keeps another phase or served model in its own row, and an unpriced model as null', () => {
    const rows = [
      { phase: 'implement' as const, model: OPUS },
      { phase: 'pr-ci' as const, model: OPUS },
      { phase: 'pr-ci' as const, model: 'claude-next-9' }
    ].reduce(
      (kept, one) => stewardUsageWith(kept, { ...one, baseline: OPUS, usage: step }),
      stewardUsageWith([], { phase: null, model: OPUS, baseline: OPUS, usage: null })
    )
    expect(rows.map((one) => `${one.phase}/${one.model}`)).toEqual([
      'implement/claude-opus-5-5',
      'pr-ci/claude-opus-5-5',
      'pr-ci/claude-next-9'
    ])
    expect(rows[2]).toMatchObject({ usd: null })
    expect(rows[2]?.baselineUsd).toBeCloseTo(0.126, 9)
  })
})
