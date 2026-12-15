import type { EngineInterface } from 'claude-code'

import { gameLocale } from './game-strings'
import {
  compactInstructionsOf,
  CONTEXT_STEWARD_DEFAULT,
  contextBoundaryOf,
  contextMoveOf,
  contextStatusOf,
  type ContextBoundary,
  type ContextOutcome,
  type ContextRole,
  type ContextStewardConfig
} from './steward-context-rules'
import { isLeadStarted } from './lead-started'
import { isPaneSession } from './pane-session'
import { isAskWaiting, noteBackgroundAsk } from './steward-context-asks'
import { isMember, runtime } from './steward-runtime'

// The context steward (ORCA-1714, ORCA-1753): a member's, the lead's or another Orca pane's main
// conversation is compacted when a turn closed a task past the threshold, or past 80% of the window,
// instead of running on to Claude's own auto-compact near the end of the window. Only at a main
// turn's end, so never mid-turn nor while the session waits in an ask, a backgrounded one too. The
// window is the one Claude Code compacts against (400k managed), not the model's 1M. Measure mode
// only logs.

export const CONTEXT_STORE_KEY = 'contextSteward'
const LOG_MAX = 50
// Why a wait: `$.session.compact` rejects while the turn that just ended still runs, and another
// steward compacting at the same boundary lands first, which the re-read below then sees.
const COMPACT_AFTER_MS = 1500

export type ContextLogRow = {
  at: number
  session: string
  /** Absent on rows written before ORCA-1753, all of them a member's. */
  role?: ContextRole
  mode: ContextStewardConfig['mode']
  why: 'task-closed' | 'hard-limit'
  boundary: ContextBoundary | null
  before: number
  window: number
  outcome: ContextOutcome['kind']
  after?: number
  reason?: string
}

const ROLES: readonly ContextRole[] = ['member', 'lead', 'pane']
const NO_BOUNDARY: Readonly<Record<ContextRole, ContextBoundary | null>> = {
  member: null,
  lead: null,
  pane: null
}

const state: {
  config: ContextStewardConfig
  /** Why per role: the tool call is judged before the turn end resolves whose session this is. */
  boundary: Record<ContextRole, ContextBoundary | null>
  /** The hard limit acts once per compaction, not on every turn past it, measured or failed. */
  isHardSpent: boolean
} = { config: CONTEXT_STEWARD_DEFAULT, boundary: { ...NO_BOUNDARY }, isHardSpent: false }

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

/** Whose conversation this is; null for a nested `claude` or a session Orca did not launch. */
async function contextRoleOf($: EngineInterface): Promise<ContextRole | null> {
  if (await isMember($)) {
    return 'member'
  }
  if (runtime.role === 'member' || !(await isPaneSession($))) {
    return null
  }
  const pane = await $.env.get('ORCA_PANE_KEY').catch(() => undefined)
  if (pane === undefined || pane === '') {
    return null
  }
  return (await isLeadStarted($).catch(() => false)) ? 'lead' : 'pane'
}

/** A main-loop tool call that ran: a report, a PR or a merge closes the task the session was on. */
export function noteContextToolCall(
  e: { tool: unknown; agentId?: string },
  answered: { isError?: true; result?: unknown },
  now: number
): void {
  if (e.agentId !== undefined || state.config.mode === 'off') {
    return
  }
  const command: unknown = Reflect.get(e, 'command')
  if (String(e.tool) === 'Bash' && typeof command === 'string') {
    noteBackgroundAsk(command, answered.result, now)
  }
  const call = {
    tool: String(e.tool),
    ...(typeof command === 'string' ? { command } : {}),
    isError: answered.isError === true
  }
  for (const role of ROLES) {
    state.boundary[role] = contextBoundaryOf(call, role) ?? state.boundary[role]
  }
}

async function compactNow(
  $: EngineInterface,
  role: ContextRole,
  why: 'task-closed' | 'hard-limit',
  before: number,
  window: number
): Promise<void> {
  const boundary = state.boundary[role]
  if (isAskWaiting(await $.clock.now())) {
    return
  }
  const usage = await $.session.usage().catch(() => null)
  const tokens = usage?.context.tokens ?? before
  // Why: another plugin's steward or the person compacted in the meantime.
  if (contextMoveOf({ config: state.config, tokens, window, boundary, role }).act !== 'compact') {
    return
  }
  let outcome: ContextOutcome
  try {
    // Why: a turn that started meanwhile (a watch line, the person) makes this reject, never mid-turn.
    const result = await $.session.compact({ instructions: compactInstructionsOf(role) })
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
  state.boundary = { ...NO_BOUNDARY }
  state.isHardSpent = outcome.kind !== 'compacted' && (state.isHardSpent || why === 'hard-limit')
  $.ui.status(contextStatusOf(outcome, why, gameLocale()))
  await logRow($, {
    role,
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
  const role = state.config.mode === 'off' ? null : await contextRoleOf($)
  // Why the boundary stays: the turn that reads the ask's answer closes the task instead.
  if (role === null || isAskWaiting(await $.clock.now())) {
    return
  }
  // Why the breakdown: context.window is the model's (1M), not the window Claude compacts against.
  const usage = await $.session.usage({ breakdown: 'summary' }).catch(() => null)
  const tokens = usage?.context.tokens ?? null
  const window = usage?.context.breakdown?.rawMaxTokens ?? usage?.context.window ?? 0
  const move = contextMoveOf({
    config: state.config,
    tokens,
    window,
    boundary: state.boundary[role],
    role
  })
  if (move.act === 'none' || tokens === null || (move.why === 'hard-limit' && state.isHardSpent)) {
    return
  }
  if (move.act === 'measure') {
    state.isHardSpent = state.isHardSpent || move.why === 'hard-limit'
    state.boundary = { ...NO_BOUNDARY }
    $.ui.status(contextStatusOf({ kind: 'measured', before: tokens }, move.why, gameLocale()))
    await logRow($, {
      role,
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
    void compactNow($, role, move.why, tokens, window).catch(() => undefined)
  })
}

/** A main turn ended; an aborted one means the person stepped in, so nothing moves. */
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
  state.boundary = { ...NO_BOUNDARY }
  state.isHardSpent = false
}
