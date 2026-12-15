import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  cacheEnvOf,
  cacheTtlOf
} from '../../../resources/claude-plugins/orca-game/hooks/steward-cache'
import { preCompactGateBandsOf } from './precompact-gate-bands'
import {
  ALLOW,
  assistantLine,
  dir,
  gate,
  HOLD,
  hookInput,
  MIN,
  runGate,
  transcriptOf,
  type Turn
} from './precompact-gate-test-harness'

// The managed account's 400k window (auto-compact-window-seed.ts): due 367k, ceiling 380k.
const { due: DUE, ceiling: CEILING } = preCompactGateBandsOf(400_000)
const WARM_BAND = Math.round((DUE + CEILING) / 2)
const BELOW_DUE = DUE - 50_000

describe('PreCompact gate bands at the managed 400k window (ORCA-1753)', () => {
  it('lets a 400k window compact at 380k, warm or cold, where it was held until 637.5k', () => {
    expect(gate([{ context: 380_000, ageMs: 1 * MIN }])).toBe(ALLOW)
    expect(gate([{ context: 380_000, ageMs: 120 * MIN }])).toBe(ALLOW)
  })

  it('places the due point where Claude Code asks and the ceiling at the window end', () => {
    expect(preCompactGateBandsOf(400_000)).toEqual({ due: 367_000, ceiling: 380_000 })
  })

  it('keeps the native 1M window below its blocking limit', () => {
    expect(preCompactGateBandsOf(1_000_000)).toEqual({ due: 967_000, ceiling: 850_000 })
  })

  it('holds below the due point, even while the cache is warm', () => {
    expect(gate([{ context: BELOW_DUE, ageMs: 1 * MIN }])).toBe(HOLD)
    expect(gate([{ context: BELOW_DUE, ageMs: 120 * MIN }])).toBe(HOLD)
  })

  it('between the due point and the ceiling, allows only while the cache is warm', () => {
    expect(gate([{ context: WARM_BAND, ageMs: 10 * MIN }])).toBe(ALLOW)
    expect(gate([{ context: WARM_BAND, ageMs: 61 * MIN }])).toBe(HOLD)
  })

  it('always allows at or above the ceiling, a cold cache included', () => {
    expect(gate([{ context: CEILING, ageMs: 120 * MIN }])).toBe(ALLOW)
    expect(gate([{ context: 700_000, ageMs: 120 * MIN }])).toBe(ALLOW)
  })

  it('judges the last main-thread assistant turn, skipping sidechain and synthetic lines', () => {
    const turns: Turn[] = [
      { context: WARM_BAND, ageMs: 120 * MIN },
      { context: BELOW_DUE, ageMs: 1 * MIN },
      { context: CEILING + 1, ageMs: 1 * MIN, sidechain: true },
      { context: CEILING + 1, ageMs: 1 * MIN, model: '<synthetic>' }
    ]
    expect(gate(turns)).toBe(HOLD)
  })
})

describe('PreCompact gate fails open', () => {
  it('allows a model whose window it does not know', () => {
    expect(gate([{ context: BELOW_DUE, ageMs: 1 * MIN, model: 'claude-sonnet-4-6' }])).toBe(ALLOW)
  })

  it('allows a missing transcript, garbage, an empty payload and a session outside Orca', () => {
    expect(runGate(hookInput(join(dir, 'missing.jsonl')))).toBe(ALLOW)
    expect(runGate(hookInput(transcriptOf(['{not json', '\u0000\u0001'])))).toBe(ALLOW)
    expect(runGate('')).toBe(ALLOW)
    expect(runGate('not json at all')).toBe(ALLOW)
    const held = hookInput(transcriptOf([assistantLine({ context: BELOW_DUE, ageMs: MIN })]))
    expect(runGate(held, { ORCA_PANE_KEY: '' })).toBe(ALLOW)
  })

  it('reads only the tail, so a turn older than the last 256 KiB is not seen', () => {
    const path = transcriptOf([assistantLine({ context: BELOW_DUE, ageMs: MIN })])
    const filler = `${JSON.stringify({ type: 'user', message: { content: 'x'.repeat(4096) } })}\n`
    appendFileSync(path, filler.repeat(70))
    expect(runGate(hookInput(path))).toBe(ALLOW)
  })
})

describe('PreCompact gate TTL agrees with steward-cache', () => {
  const envCases: Record<string, string>[] = [
    {},
    { ANTHROPIC_API_KEY: 'sk' },
    { ANTHROPIC_API_KEY: 'sk', CLAUDE_CODE_PROMPT_CACHE_TTL: '1h' },
    { ANTHROPIC_API_KEY: 'sk', ENABLE_PROMPT_CACHING_1H: '1' },
    { CLAUDE_CODE_USE_BEDROCK: '1' },
    { CLAUDE_CODE_USE_VERTEX: '0' },
    { FORCE_PROMPT_CACHING_5M: '1', CLAUDE_CODE_PROMPT_CACHE_TTL: '1h' },
    { CLAUDE_CODE_PROMPT_CACHE_TTL: '5m' }
  ]
  it.each(envCases)('before any write names a TTL, env %o', (env) => {
    const expected = cacheEnvOf(env).ttl === '1h' ? ALLOW : HOLD
    const written = { ephemeral1h: 0, ephemeral5m: 0 }
    expect(gate([{ context: WARM_BAND, ageMs: 10 * MIN, written }], env)).toBe(expected)
  })

  it.each([
    [{ ephemeral1h: 4000, ephemeral5m: 0 }, { ANTHROPIC_API_KEY: 'sk' }],
    [{ ephemeral1h: 0, ephemeral5m: 4000 }, {}]
  ])('the last write %o wins over the login %o', (written, env) => {
    const expected = cacheTtlOf(written, cacheEnvOf(env).login) === '1h' ? ALLOW : HOLD
    expect(gate([{ context: WARM_BAND, ageMs: 10 * MIN, written }], env)).toBe(expected)
  })
})
