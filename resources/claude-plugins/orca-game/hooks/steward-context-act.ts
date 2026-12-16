import type { EngineInterface } from 'claude-code'

import { gameLocale } from './game-strings'
import type { CacheTtl } from './steward-cache'
import { contextCostOf } from './steward-context-cost'
import { askContextJudge, type ContextJudgeInput } from './steward-context-judge'
import {
  compactInstructionsOf,
  contextStatusOf,
  type ContextBoundary,
  type ContextOutcome,
  type ContextRole,
  type ContextStewardConfig,
  type ContextWhy
} from './steward-context-rules'
import { isSteering, note, runtime } from './steward-runtime'

// What the context steward does once a moment is due (ORCA-1768): asks Haiku, compacts or waits,
// says so on the status line and logs the decision to its store and, for a member or the lead,
// to the steward's own log that `orca game steward-log` prints.

export const CONTEXT_STORE_KEY = 'contextSteward'
const LOG_MAX = 50
// Why: a re-read this far under what the moment saw means someone else compacted first.
const COMPACTED_ELSEWHERE = 0.6

export type ContextLogRow = {
  at: number
  session: string
  /** Absent on rows written before ORCA-1753, all of them a member's. */
  role?: ContextRole
  mode: ContextStewardConfig['mode']
  /** The moment, or `ceiling`; rows before ORCA-1768 say `task-closed` or `hard-limit`. */
  why: ContextWhy | 'task-closed' | 'hard-limit'
  boundary: ContextBoundary | null
  /** Who decided; absent before ORCA-1768. */
  source?: 'haiku' | 'ceiling'
  decision?: 'compact' | 'wait'
  /** Haiku's own why, its focus for the summary, or why it gave no verdict. */
  said?: string
  keep?: string
  judgeTokens?: { input: number; output: number }
  cache?: { warm: boolean; ttl: CacheTtl }
  before: number
  window: number
  ceiling?: number
  outcome: ContextOutcome['kind'] | 'unjudged'
  after?: number
  reason?: string
}

export type ContextSession = {
  role: ContextRole
  why: ContextWhy
  boundary: ContextBoundary | null
  tokens: number
  window: number
  ceiling: number
  cache: { warm: boolean; ttl: CacheTtl; minutes: number }
  idleMinutes: number
  model: string
  summaryTokens: number
  /** The system prompt, tools and memory a compaction keeps; 0 when unread. */
  fixedTokens: number
  tools: readonly string[]
}

export type ContextActResult = {
  outcome: ContextOutcome['kind'] | 'unjudged' | 'deferred'
  after?: number
}
/** Runs a compaction Haiku chose later, from an event where the engine allows one. */
export type ContextDefer = (compact: () => Promise<ContextActResult>) => void

async function logRow($: EngineInterface, row: Omit<ContextLogRow, 'at' | 'session'>) {
  const [at, session, held] = await Promise.all([
    $.clock.now(),
    $.session.id(),
    $.store.get(CONTEXT_STORE_KEY)
  ])
  const rows = Array.isArray(held) ? (held as ContextLogRow[]) : []
  await $.store.set(CONTEXT_STORE_KEY, [...rows, { at, session, ...row }].slice(-LOG_MAX))
}

/** The steward log's row, for a member or the lead: the pick stays, the why says the decision. */
async function noteSteward(
  $: EngineInterface,
  s: ContextSession,
  row: Omit<ContextLogRow, 'at' | 'session'>
): Promise<void> {
  const pick = runtime.pick ?? runtime.base
  if (!isSteering() || pick === null) {
    return
  }
  const verb =
    row.source === 'ceiling'
      ? 'safety ceiling'
      : row.decision === 'compact'
        ? 'compact now'
        : row.decision === 'wait'
          ? 'wait'
          : 'no verdict'
  const after = row.after === undefined ? '' : ` → ${Math.round(row.after / 1000)}k`
  const said = row.said ? `: ${row.said}` : ''
  const cost = contextCostOf({
    ...s.cache,
    model: s.model,
    tokens: s.tokens,
    summaryTokens: s.summaryTokens,
    fixedTokens: s.fixedTokens
  })
  await note($, {
    moment: 'context',
    phase: runtime.track.phase,
    from: pick,
    to: pick,
    applied: row.outcome === 'compacted',
    source: row.source ?? 'haiku',
    why: `${verb} (${s.why}${s.boundary ? ` ${s.boundary}` : ''}, ${Math.round(s.tokens / 1000)}k${after}, ${row.outcome})${said}`,
    ...(row.judgeTokens ? { tokens: row.judgeTokens } : {}),
    ...(row.reason ? { failure: row.reason } : {}),
    cache: {
      warm: s.cache.warm,
      known: true,
      ttl: s.cache.ttl,
      contextTokens: s.tokens,
      why: row.decision ?? 'ceiling',
      extraUsd: cost ? cost.compactNowUsd - cost.stayNextUsd : null,
      breakEven: cost?.breakEvenRequests ?? null,
      savingUsd: null
    }
  }).catch(() => undefined)
}

async function compactOnce(
  $: EngineInterface,
  s: ContextSession,
  focus: string | undefined
): Promise<ContextOutcome> {
  const usage = await $.session.usage().catch(() => null)
  const tokens = usage?.context.tokens ?? s.tokens
  if (tokens < s.tokens * COMPACTED_ELSEWHERE) {
    return { kind: 'failed', before: tokens, reason: 'compacted elsewhere' }
  }
  try {
    // Why: a turn that started meanwhile (a watch line, the person) makes this reject, never mid-turn.
    const result = await $.session.compact({ instructions: compactInstructionsOf(s.role, focus) })
    return result.skip !== undefined
      ? { kind: 'failed', before: tokens, reason: result.skip }
      : {
          kind: 'compacted',
          before: result.tokensBefore ?? tokens,
          after: result.tokensAfter ?? null
        }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { kind: 'failed', before: tokens, reason: reason.slice(0, 120) }
  }
}

/** Compacts (or, in measure mode, says it would) and logs; the ceiling's and Haiku's shared end. */
async function compactAndLog(
  $: EngineInterface,
  config: ContextStewardConfig,
  s: ContextSession,
  row: Pick<ContextLogRow, 'source' | 'decision' | 'said' | 'keep' | 'judgeTokens'>,
  focus: string | undefined
): Promise<ContextActResult> {
  const outcome: ContextOutcome =
    config.mode === 'active'
      ? await compactOnce($, s, focus)
      : { kind: 'measured', before: s.tokens }
  const full = {
    ...row,
    role: s.role,
    mode: config.mode,
    why: s.why,
    boundary: s.boundary,
    before: outcome.before,
    window: s.window,
    ceiling: s.ceiling,
    cache: { warm: s.cache.warm, ttl: s.cache.ttl },
    outcome: outcome.kind,
    ...(outcome.kind === 'compacted' && outcome.after !== null ? { after: outcome.after } : {}),
    ...(outcome.kind === 'failed' ? { reason: outcome.reason } : {})
  }
  $.ui.status(contextStatusOf(outcome, s.why, gameLocale(), row.said))
  await logRow($, full)
  await noteSteward($, s, full)
  return { outcome: outcome.kind, ...(full.after === undefined ? {} : { after: full.after }) }
}

/** The safety ceiling: compacts without asking anyone. */
export function compactAtCeiling(
  $: EngineInterface,
  config: ContextStewardConfig,
  s: ContextSession
): Promise<ContextActResult> {
  return compactAndLog($, config, s, { source: 'ceiling' }, undefined)
}

/** A moment: Haiku says compact now or wait, with why and what the summary keeps. */
export async function judgeAndAct(
  $: EngineInterface,
  config: ContextStewardConfig,
  s: ContextSession,
  extra: { phase: string | null; task: string },
  defer?: ContextDefer
): Promise<ContextActResult> {
  if (s.why === 'ceiling') {
    return compactAtCeiling($, config, s)
  }
  const input: ContextJudgeInput = {
    role: s.role,
    moment: s.why,
    boundary: s.boundary,
    tokens: s.tokens,
    window: s.window,
    ceiling: s.ceiling,
    cache: s.cache,
    idleMinutes: s.idleMinutes,
    cost: contextCostOf({
      ...s.cache,
      model: s.model,
      tokens: s.tokens,
      summaryTokens: s.summaryTokens,
      fixedTokens: s.fixedTokens
    }),
    summaryTokens: s.summaryTokens + s.fixedTokens,
    phase: extra.phase,
    task: extra.task,
    tools: s.tools
  }
  const judged = await askContextJudge($, input)
  if (judged.verdict === null) {
    const row = {
      role: s.role,
      mode: config.mode,
      why: s.why,
      boundary: s.boundary,
      source: 'haiku' as const,
      said: `no verdict (${judged.failure})`,
      reason: judged.failure,
      before: s.tokens,
      window: s.window,
      ceiling: s.ceiling,
      cache: { warm: s.cache.warm, ttl: s.cache.ttl },
      outcome: 'unjudged' as const
    }
    $.ui.status(
      contextStatusOf(
        { kind: 'waited', before: s.tokens, ceiling: s.ceiling },
        s.why,
        gameLocale(),
        row.said
      )
    )
    await logRow($, row)
    await noteSteward($, s, row)
    return { outcome: 'unjudged' }
  }
  const { verdict, tokens } = judged
  if (verdict.decision === 'compact') {
    const compact = () =>
      compactAndLog(
        $,
        config,
        s,
        {
          source: 'haiku',
          decision: 'compact',
          said: verdict.why,
          keep: verdict.keep,
          judgeTokens: tokens
        },
        verdict.keep
      )
    if (defer !== undefined && config.mode === 'active') {
      defer(compact)
      return { outcome: 'deferred' }
    }
    return compact()
  }
  const row = {
    role: s.role,
    mode: config.mode,
    why: s.why,
    boundary: s.boundary,
    source: 'haiku' as const,
    decision: 'wait' as const,
    said: verdict.why,
    judgeTokens: tokens,
    before: s.tokens,
    window: s.window,
    ceiling: s.ceiling,
    cache: { warm: s.cache.warm, ttl: s.cache.ttl },
    outcome: 'waited' as const
  }
  $.ui.status(
    contextStatusOf(
      { kind: 'waited', before: s.tokens, ceiling: s.ceiling },
      s.why,
      gameLocale(),
      verdict.why
    )
  )
  await logRow($, row)
  await noteSteward($, s, row)
  return { outcome: 'waited' }
}
