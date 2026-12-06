import { modelPriceOf, type CacheLogin } from './steward-cache'
import type { StewardPhase } from './steward-rules'

// The member's own main-loop usage per phase and served model, priced at that model and at the
// session's launch model, the fixed baseline `orca game steward-report` compares with (ORCA-1387).

export type StewardUsageRow = {
  phase: StewardPhase | null
  model: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  /** Estimated USD at the served model and at the baseline; null once a step was unpriced. */
  usd: number | null
  baselineUsd: number | null
}

/** What a decision carries: the usage since the previous decision that carried one. */
export type StewardUsage = { login: CacheLogin; baseline: string; rows: StewardUsageRow[] }

const ROWS_MAX = 12

type StepTokens = {
  input: number
  output: number
  cacheRead: number
  write5m: number
  write1h: number
}

const countOf = (usage: object, key: string): number => {
  const value: unknown = Reflect.get(usage, key)
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

/** A step's tokens, read loosely: an older engine sends no usage, or no TTL split of the writes. */
export function stepTokensOf(usage: unknown): StepTokens | null {
  if (typeof usage !== 'object' || usage === null) {
    return null
  }
  const write1h = countOf(usage, 'ephemeral_1h_input_tokens')
  const written = Math.max(
    countOf(usage, 'cache_creation_input_tokens'),
    write1h + countOf(usage, 'ephemeral_5m_input_tokens')
  )
  return {
    input: countOf(usage, 'input_tokens'),
    output: countOf(usage, 'output_tokens'),
    cacheRead: countOf(usage, 'cache_read_input_tokens'),
    write5m: written - write1h,
    write1h
  }
}

/** One step's estimated USD on `model`; null when the price table does not name it. */
export function stepUsdOf(model: string, tokens: StepTokens): number | null {
  const prompt = tokens.input + tokens.cacheRead + tokens.write5m + tokens.write1h
  const price = modelPriceOf(model, prompt)
  if (price === null) {
    return null
  }
  // Why from write5m: a 5-minute cache write is priced at 1.25 times base input.
  const input = price.write5m / 1.25
  const usd =
    tokens.input * input +
    tokens.cacheRead * price.read +
    tokens.write5m * price.write5m +
    tokens.write1h * price.write1h +
    tokens.output * price.output
  return usd / 1_000_000
}

const plus = (a: number | null, b: number | null): number | null =>
  a === null || b === null ? null : a + b

/** The rows with one more main step added to its phase and served model. */
export function stewardUsageWith(
  rows: readonly StewardUsageRow[],
  step: { phase: StewardPhase | null; model: string; baseline: string; usage: unknown }
): StewardUsageRow[] {
  const tokens = stepTokensOf(step.usage)
  if (tokens === null) {
    return [...rows]
  }
  const added: StewardUsageRow = {
    phase: step.phase,
    model: step.model,
    input: tokens.input,
    output: tokens.output,
    cacheRead: tokens.cacheRead,
    cacheWrite: tokens.write5m + tokens.write1h,
    usd: stepUsdOf(step.model, tokens),
    baselineUsd: stepUsdOf(step.baseline, tokens)
  }
  const at = rows.findIndex((one) => one.phase === step.phase && one.model === step.model)
  const kept = rows[at]
  if (kept === undefined) {
    return [...rows, added].slice(-ROWS_MAX)
  }
  const merged: StewardUsageRow = {
    ...kept,
    input: kept.input + added.input,
    output: kept.output + added.output,
    cacheRead: kept.cacheRead + added.cacheRead,
    cacheWrite: kept.cacheWrite + added.cacheWrite,
    usd: plus(kept.usd, added.usd),
    baselineUsd: plus(kept.baselineUsd, added.baselineUsd)
  }
  return rows.map((one, index) => (index === at ? merged : one))
}
