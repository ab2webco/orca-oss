import { GAME_PLAN_PHASES, type GamePlanPhaseName } from './orchestrator-game-effort-plan'
import { parseGameStewardUsage, type GameStewardUsage } from './orchestrator-game-steward-usage'
import { stripTerminalControl } from './terminal-control-stripping'

// What a member pane's Orca steward reports on each state poll (ORCA-1242): its pick, the plan it
// follows and its latest decisions. Separate from Jev's report so an older lead never draws it as Jev.

export const GAME_MEMBER_STEWARD_VERSION = 1
export const GAME_MEMBER_STEWARD_DECISIONS_MAX = 10
export const GAME_STEWARD_TICKET = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/

export type GameStewardPick = { model: string; effort: string | null }

export type GameStewardDecision = {
  at: number
  moment: string
  phase: string | null
  from: GameStewardPick
  to: GameStewardPick
  applied: boolean
  source: string
  why: string
  isFloored?: true
  confidence?: number
  failure?: string
  tokens?: { input: number; output: number }
  cache?: GameStewardCache
  /** The phase this decision left, and the main-loop requests it really took (ORCA-1350). */
  phaseTurns?: { phase: GamePlanPhaseName; turns: number }
  /** The member's own usage since the previous decision that carried one (ORCA-1387). */
  usage?: GameStewardUsage
}

/** The member's prompt cache when the steward picked, and the cost of a switch (ORCA-1350). */
export type GameStewardCache = {
  warm: boolean
  /** False before the steward has seen a request: it assumes warm. */
  known: boolean
  ttl: '5m' | '1h'
  contextTokens: number
  /** effort-only, warm-hold, cold, compacted, quota, pays-back or upward. */
  why: string
  extraUsd: number | null
  breakEven: number | null
  /** The switch's expected saving over the phase's turns left; absent from an older mod (ORCA-1604). */
  savingUsd?: number | null
}

export type GameMemberSteward = {
  session: string | null
  ticket: string | null
  /** The pick it re-applies on every main step; null before its first decision. */
  model: string | null
  effort: string | null
  phase: string | null
  plan: 'plan' | 'none' | 'none-yet'
  /** Whose plan: the lead's or the kind default; null from an older mod or without a plan (ORCA-1603). */
  planSource?: 'lead' | 'kind' | null
  standDown: 'router' | 'override' | null
  pinned: { model: boolean; effort: boolean }
  stepsSeen: number
  decisions: GameStewardDecision[]
  /** Set by the host: its applied pick is still not served, so another plugin may skip its hooks. */
  skipped?: true
}

type Shape = Record<string, unknown>

const shapeOf = (value: unknown): Shape =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Shape) : {}

const wordsOf = (value: unknown, max = 64): string | null => {
  const words =
    typeof value === 'string' ? stripTerminalControl(value).replace(/\s+/g, ' ').trim() : ''
  return words === '' ? null : words.slice(0, max)
}

const countOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null

const oneOf = <T extends string>(list: readonly T[], value: unknown): T | null =>
  list.includes(value as T) ? (value as T) : null

const pickOf = (value: unknown): GameStewardPick | null => {
  const { model, effort } = shapeOf(value)
  const name = wordsOf(model)
  return name === null ? null : { model: name, effort: wordsOf(effort) }
}

// Why any sign: a switch to a cheaper cache write can cost less than staying.
const costOf = (value: unknown): number | null | undefined =>
  value === null ? null : typeof value === 'number' && Number.isFinite(value) ? value : undefined

// Why all or nothing: a half-read note would show a cost the steward never weighed.
function cacheOf(value: unknown): GameStewardCache | null {
  const raw = shapeOf(value)
  const [ttl, contextTokens, why] = [
    oneOf(['5m', '1h'], raw.ttl),
    countOf(raw.contextTokens),
    wordsOf(raw.why)
  ]
  const [extraUsd, breakEven] = [
    costOf(raw.extraUsd),
    raw.breakEven === null ? null : (countOf(raw.breakEven) ?? undefined)
  ]
  if (
    typeof raw.warm !== 'boolean' ||
    typeof raw.known !== 'boolean' ||
    !ttl ||
    contextTokens === null ||
    !why ||
    extraUsd === undefined ||
    breakEven === undefined
  ) {
    return null
  }
  const savingUsd = costOf(raw.savingUsd)
  return {
    warm: raw.warm,
    known: raw.known,
    ttl,
    contextTokens,
    why,
    extraUsd,
    breakEven,
    ...(savingUsd === undefined ? {} : { savingUsd })
  }
}

function phaseTurnsOf(value: unknown): GameStewardDecision['phaseTurns'] | null {
  const raw = shapeOf(value)
  const phase = oneOf(GAME_PLAN_PHASES, raw.phase)
  const turns = countOf(raw.turns)
  return phase && turns !== null && Number.isInteger(turns) ? { phase, turns } : null
}

// Why one bad decision is dropped alone: the rest of the history still reads.
export function parseGameStewardDecision(value: unknown): GameStewardDecision | null {
  const raw = shapeOf(value)
  const [at, moment, source] = [countOf(raw.at), wordsOf(raw.moment), wordsOf(raw.source)]
  const [from, to, why] = [pickOf(raw.from), pickOf(raw.to), wordsOf(raw.why, 240)]
  if (at === null || !moment || !from || !to || !source || why === null) {
    return null
  }
  const confidence = countOf(raw.confidence)
  const failure = wordsOf(raw.failure)
  const tokens = shapeOf(raw.tokens)
  const [input, output] = [countOf(tokens.input), countOf(tokens.output)]
  const phase = wordsOf(raw.phase)
  const cache = cacheOf(raw.cache)
  const phaseTurns = phaseTurnsOf(raw.phaseTurns)
  const usage = parseGameStewardUsage(raw.usage)
  return {
    at,
    moment,
    phase,
    from,
    to,
    applied: raw.applied === true,
    source,
    why,
    ...(raw.isFloored === true ? { isFloored: true as const } : {}),
    ...(confidence !== null && confidence <= 1 ? { confidence } : {}),
    ...(failure ? { failure } : {}),
    ...(input !== null && output !== null ? { tokens: { input, output } } : {}),
    ...(cache ? { cache } : {}),
    ...(phaseTurns ? { phaseTurns } : {}),
    ...(usage ? { usage } : {})
  }
}

/** Null when the steward stopped reporting; undefined for a shape this build cannot read, which is ignored. */
export function parseGameMemberSteward(value: unknown): GameMemberSteward | null | undefined {
  if (value === null) {
    return null
  }
  const raw = shapeOf(value)
  if (raw.version !== GAME_MEMBER_STEWARD_VERSION) {
    return undefined
  }
  const pinned = shapeOf(raw.pinned)
  const decisions = Array.isArray(raw.decisions) ? raw.decisions : []
  return {
    session: wordsOf(raw.session),
    ticket: wordsOf(raw.ticket),
    model: pickOf(raw)?.model ?? null,
    effort: pickOf(raw)?.effort ?? null,
    phase: wordsOf(raw.phase),
    plan: oneOf(['plan', 'none', 'none-yet'], raw.plan) ?? 'none-yet',
    planSource: oneOf(['lead', 'kind'] as const, raw.planSource),
    standDown: oneOf(['router', 'override'], raw.standDown),
    pinned: { model: pinned.model === true, effort: pinned.effort === true },
    stepsSeen: countOf(raw.stepsSeen) ?? 0,
    ...(raw.skipped === true ? { skipped: true as const } : {}),
    decisions: decisions
      .slice(-GAME_MEMBER_STEWARD_DECISIONS_MAX)
      .flatMap((one) => parseGameStewardDecision(one) ?? [])
  }
}

/** A steward a host relays back; it carries no version, as the host keeps the parsed report. */
export const parseRelayedGameMemberSteward = (value: unknown): GameMemberSteward | null =>
  typeof value === 'object' && value !== null
    ? (parseGameMemberSteward({ ...value, version: GAME_MEMBER_STEWARD_VERSION }) ?? null)
    : null

/** A decision about the model or effort; the context steward's rows (ORCA-1768) keep the pick. */
export const isGameStewardPickDecision = (one: GameStewardDecision): boolean =>
  one.moment !== 'stand-down' && one.moment !== 'context'

// Why 2 minutes: a new model lands on the next step, so a busy member serves it well within that.
const SKIP_GRACE_MS = 120_000

/** Risk 4b: the steward's applied pick is not what the session serves, long after it decided. */
export function isGameStewardSkipped(
  steward: GameMemberSteward,
  servedLabel: string | null,
  labelOf: (model: string) => string,
  now: number
): boolean {
  const applied = steward.decisions.findLast((one) => one.applied && isGameStewardPickDecision(one))
  return (
    steward.standDown === null &&
    steward.model !== null &&
    servedLabel !== null &&
    applied !== undefined &&
    now - applied.at >= SKIP_GRACE_MS &&
    labelOf(steward.model) !== servedLabel
  )
}

/**
 * Its latest pick when that left the member's plan: a floor, the kind table or Haiku chose it. Why
 * `cost` stays on plan: it only lowers the model of a phase that writes no code on a kind default.
 */
export function gameStewardOffPlanOf(steward: GameMemberSteward): GameStewardDecision | null {
  if (steward.plan !== 'plan') {
    return null
  }
  const latest = steward.decisions.findLast(isGameStewardPickDecision)
  const isOnPlan = latest?.source === 'plan' || latest?.source === 'cost'
  return latest && (!isOnPlan || latest.isFloored === true) ? latest : null
}
