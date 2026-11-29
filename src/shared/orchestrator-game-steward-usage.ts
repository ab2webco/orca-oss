import { GAME_PLAN_PHASES } from './orchestrator-game-effort-plan'

// The member's own usage a steward decision carries, and a ticket's total against the fixed-model
// baseline (ORCA-1387). Every USD figure is the plugin's estimate from its one price table.

export type GameStewardUsageRow = {
  phase: string | null
  model: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  usd: number | null
  baselineUsd: number | null
}

export type GameStewardLogin = 'subscription' | 'api-key' | 'provider'

/** The usage since the previous decision; `baseline` is the session's launch model. */
export type GameStewardUsage = {
  login: GameStewardLogin
  baseline: string
  rows: GameStewardUsageRow[]
}

const ROWS_MAX = 12
const NAME = /^[A-Za-z0-9][A-Za-z0-9._\-[\]]{0,79}$/

type Shape = Record<string, unknown>
const shapeOf = (value: unknown): Shape =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Shape) : {}
const countOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
const nameOf = (value: unknown): string | null =>
  typeof value === 'string' && NAME.test(value) ? value : null

function rowOf(value: unknown): GameStewardUsageRow | null {
  const raw = shapeOf(value)
  const model = nameOf(raw.model)
  const counts = [raw.input, raw.output, raw.cacheRead, raw.cacheWrite].map(countOf)
  // Why undefined: null is a step the plugin could not price, anything else unreadable.
  const [usd, baselineUsd] = [raw.usd, raw.baselineUsd].map((one) =>
    one === null ? null : (countOf(one) ?? undefined)
  )
  const phase = raw.phase === null ? null : GAME_PLAN_PHASES.find((one) => one === raw.phase)
  const [input, output, cacheRead, cacheWrite] = counts
  if (
    model === null ||
    phase === undefined ||
    input === null ||
    output === null ||
    cacheRead === null ||
    cacheWrite === null ||
    usd === undefined ||
    baselineUsd === undefined
  ) {
    return null
  }
  return { phase, model, input, output, cacheRead, cacheWrite, usd, baselineUsd }
}

/** Null for a shape this build cannot read; a row it cannot read is dropped alone. */
export function parseGameStewardUsage(value: unknown): GameStewardUsage | null {
  const raw = shapeOf(value)
  const login = (['subscription', 'api-key', 'provider'] as const).find((one) => one === raw.login)
  const baseline = nameOf(raw.baseline)
  const rows = Array.isArray(raw.rows)
    ? raw.rows.slice(0, ROWS_MAX).flatMap((one) => rowOf(one) ?? [])
    : []
  return login && baseline && rows.length > 0 ? { login, baseline, rows } : null
}

export type GameStewardUsageTotal = Omit<GameStewardUsageRow, 'phase' | 'model'>

export type GameStewardSavings = {
  /** True when every login paid per token; otherwise the report shows plan usage, not dollars. */
  isPaid: boolean
  baselines: string[]
  phases: (GameStewardUsageTotal & { phase: string | null; models: string[] })[]
  total: GameStewardUsageTotal
}

const ZERO: GameStewardUsageTotal = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  usd: 0,
  baselineUsd: 0
}

const plus = (a: number | null, b: number | null): number | null =>
  a === null || b === null ? null : a + b

const sumOf = (a: GameStewardUsageTotal, b: GameStewardUsageTotal): GameStewardUsageTotal => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  usd: plus(a.usd, b.usd),
  baselineUsd: plus(a.baselineUsd, b.baselineUsd)
})

const phaseRank = (phase: string | null): number =>
  phase === null ? GAME_PLAN_PHASES.length : GAME_PLAN_PHASES.indexOf(phase as never)

/** A ticket's usage by phase, in plan order; null when no decision carried any. */
export function gameStewardSavingsOf(
  entries: readonly { usage?: GameStewardUsage }[]
): GameStewardSavings | null {
  const usages = entries.flatMap((one) => one.usage ?? [])
  if (usages.length === 0) {
    return null
  }
  const byPhase = new Map<string | null, GameStewardSavings['phases'][number]>()
  for (const row of usages.flatMap((one) => one.rows)) {
    const kept = byPhase.get(row.phase) ?? { ...ZERO, phase: row.phase, models: [] }
    const models = kept.models.includes(row.model) ? kept.models : [...kept.models, row.model]
    byPhase.set(row.phase, { ...sumOf(kept, row), phase: row.phase, models })
  }
  const phases = [...byPhase.values()].sort((a, b) => phaseRank(a.phase) - phaseRank(b.phase))
  return {
    isPaid: usages.every((one) => one.login !== 'subscription'),
    baselines: [...new Set(usages.map((one) => one.baseline))],
    phases,
    total: phases.reduce<GameStewardUsageTotal>((sum, one) => sumOf(sum, one), ZERO)
  }
}
