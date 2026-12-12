import type { EngineInterface } from 'claude-code'

import { gameLocale } from './game-strings'
import {
  CONTEXT_COMPACT_INSTRUCTIONS,
  CONTEXT_STEWARD_DEFAULT,
  contextBoundaryOf,
  contextMoveOf,
  contextStatusOf,
  type ContextBoundary,
  type ContextOutcome,
  type ContextStewardConfig
} from './steward-context-rules'
import { isMember } from './steward-runtime'

// The context steward (ORCA-1714): a member's main conversation is compacted when a turn closed a
// task past the account's threshold, or past 80% of the window, instead of running on to Claude's
// own auto-compact near the end of the window. Measure mode only logs and says what it would do.

export const CONTEXT_STORE_KEY = 'contextSteward'
const LOG_MAX = 50
// Why a wait: `$.session.compact` rejects while the turn that just ended still runs, and another
// steward compacting at the same boundary lands first, which the re-read below then sees.
const COMPACT_AFTER_MS = 1500

export type ContextLogRow = {
  at: number
  session: string
  mode: ContextStewardConfig['mode']
  why: 'task-closed' | 'hard-limit'
  boundary: ContextBoundary | null
  before: number
  window: number
  outcome: ContextOutcome['kind']
  after?: number
  reason?: string
}

const state: {
  config: ContextStewardConfig
  boundary: ContextBoundary | null
  /** The hard limit acts once per compaction, not on every turn past it, measured or failed. */
  isHardSpent: boolean
} = { config: CONTEXT_STEWARD_DEFAULT, boundary: null, isHardSpent: false }

export const setContextStewardConfig = (config: ContextStewardConfig): void => {
  state.config = config
}

async function logRow(
  $: EngineInterface,
  row: Omit<ContextLogRow, 'at' | 'session'>
): Promise<void> {
  const [at, session, held] = await Promise.all([
    $.clock.now(),
    $.session.id(),
    $.store.get(CONTEXT_STORE_KEY)
  ])
  const rows = Array.isArray(held) ? (held as ContextLogRow[]) : []
  await $.store.set(CONTEXT_STORE_KEY, [...rows, { at, session, ...row }].slice(-LOG_MAX))
}

/** A main-loop tool call that ran: a report or a PR closes the task the member was on. */
export function noteContextToolCall(
  e: { tool: unknown; agentId?: string },
  answered: { isError?: true }
): void {
  if (e.agentId !== undefined || state.config.mode === 'off') {
    return
  }
  const command: unknown = Reflect.get(e, 'command')
  const boundary = contextBoundaryOf({
    tool: String(e.tool),
    ...(typeof command === 'string' ? { command } : {}),
    isError: answered.isError === true
  })
  if (boundary !== null) {
    state.boundary = boundary
  }
}

async function compactNow(
  $: EngineInterface,
  why: 'task-closed' | 'hard-limit',
  before: number,
  window: number
): Promise<void> {
  const boundary = state.boundary
  const usage = await $.session.usage().catch(() => null)
  const tokens = usage?.context.tokens ?? before
  // Why: another plugin's steward or the person compacted in the meantime.
  if (contextMoveOf({ config: state.config, tokens, window, boundary }).act !== 'compact') {
    return
  }
  let outcome: ContextOutcome
  try {
    const result = await $.session.compact({
      instructions: CONTEXT_COMPACT_INSTRUCTIONS
    })
    outcome =
      result.skip !== undefined
        ? { kind: 'failed', before: tokens, reason: result.skip }
        : {
            kind: 'compacted',
            before: result.tokensBefore ?? tokens,
            after: result.tokensAfter ?? null
          }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    outcome = { kind: 'failed', before: tokens, reason: reason.slice(0, 120) }
  }
  // Why no retry on failure: a headless member can never compact, and would log it every turn.
  state.boundary = null
  state.isHardSpent = outcome.kind !== 'compacted' && (state.isHardSpent || why === 'hard-limit')
  $.ui.status(contextStatusOf(outcome, why, gameLocale()))
  await logRow($, {
    mode: 'active',
    why,
    boundary,
    before: outcome.before,
    window,
    outcome: outcome.kind,
    ...(outcome.kind === 'compacted' && outcome.after !== null ? { after: outcome.after } : {}),
    ...(outcome.kind === 'failed' ? { reason: outcome.reason } : {})
  })
}

async function onTurnEnd($: EngineInterface): Promise<void> {
  if (state.config.mode === 'off' || !(await isMember($))) {
    return
  }
  const usage = await $.session.usage().catch(() => null)
  const tokens = usage?.context.tokens ?? null
  const window = usage?.context.window ?? 0
  const move = contextMoveOf({
    config: state.config,
    tokens,
    window,
    boundary: state.boundary
  })
  if (move.act === 'none' || tokens === null || (move.why === 'hard-limit' && state.isHardSpent)) {
    return
  }
  if (move.act === 'measure') {
    state.isHardSpent = state.isHardSpent || move.why === 'hard-limit'
    state.boundary = null
    $.ui.status(contextStatusOf({ kind: 'measured', before: tokens }, move.why, gameLocale()))
    await logRow($, {
      mode: 'measure',
      why: move.why,
      boundary: move.boundary,
      before: tokens,
      window,
      outcome: 'measured'
    })
    return
  }
  $.clock.after(COMPACT_AFTER_MS, () => {
    void compactNow($, move.why, tokens, window).catch(() => undefined)
  })
}

/** A member's main turn ended; an aborted one means the person stepped in, so nothing moves. */
export function noteContextTurnEnd(
  $: EngineInterface,
  e: { agentId?: string; isAborted: boolean }
): void {
  if (e.agentId === undefined && !e.isAborted) {
    void onTurnEnd($).catch(() => undefined)
  }
}

/** Any compaction of the main conversation, Claude's, another plugin's or the person's, starts over. */
export function noteContextCompacted(): void {
  state.boundary = null
  state.isHardSpent = false
}
