import type { EngineInterface } from 'claude-code'

import {
  judgeAndAct,
  type ContextActResult,
  type ContextDefer,
  type ContextSession
} from './steward-context-act'
import { isAskWaiting, noteBackgroundAsk } from './steward-context-asks'
import { CONTEXT_JUDGE_BUDGET } from './steward-context-judge'
import {
  contextBoundaryOf,
  contextMomentOf,
  contextMoveOf,
  type ContextBoundary,
  type ContextMoment,
  type ContextRole,
  type ContextStewardConfig
} from './steward-context-rules'
import {
  contextRoleOf,
  contextSessionOf,
  contextState,
  contextTaskOf,
  NO_BOUNDARY,
  TTL_MS
} from './steward-context-session'
import { runtime } from './steward-runtime'

export { CONTEXT_STORE_KEY, type ContextLogRow } from './steward-context-act'

// The context steward (ORCA-1714, ORCA-1753, ORCA-1768): at each key moment of a member's, the
// lead's or another Orca pane's main conversation (a task closed, a phase changed, the cache lapsed
// while idle, a turn about to start on a cold cache) Haiku decides whether it compacts now or waits;
// past the safety ceiling it compacts without asking. Only between turns, never while an ask the
// session sent to the background still waits. Measure mode decides and logs without compacting.

// Why a wait: `$.session.compact` rejects while the turn that just ended still runs.
const COMPACT_AFTER_MS = 1500
// Why past the TTL: the cache's own clock started at the last request, a little before the turn end.
const IDLE_SLACK_MS = 5000
const TOOL_LINES = 10
const ROLES: readonly ContextRole[] = ['member', 'lead', 'pane']

export const setContextStewardConfig = (config: ContextStewardConfig): void => {
  contextState.config = config
}

/** Before the steward reads a main call: the phase it found, so a move in the first turn counts. */
export function noteContextPhaseBefore(e: { agentId?: string }): void {
  if (e.agentId === undefined) {
    contextState.lastPhase ??= runtime.track.phase
  }
}

/** A main-loop tool call that ran: a report, a PR or a merge closes the task the session was on. */
export function noteContextToolCall(
  e: { tool: unknown; agentId?: string },
  answered: { isError?: true; result?: unknown },
  now: number
): void {
  if (e.agentId !== undefined || contextState.config.mode === 'off') {
    return
  }
  const command: unknown = Reflect.get(e, 'command')
  const path: unknown = Reflect.get(e, 'file_path')
  if (String(e.tool) === 'Bash' && typeof command === 'string') {
    noteBackgroundAsk(command, answered.result, now)
  }
  const detail = typeof command === 'string' ? command : typeof path === 'string' ? path : ''
  contextState.tools = [...contextState.tools, `${String(e.tool)} ${detail}`.slice(0, 120)].slice(
    -TOOL_LINES
  )
  const call = {
    tool: String(e.tool),
    ...(typeof command === 'string' ? { command } : {}),
    isError: answered.isError === true
  }
  for (const role of ROLES) {
    contextState.boundary[role] = contextBoundaryOf(call, role) ?? contextState.boundary[role]
  }
}

/** Runs a due moment, or the ceiling, through Haiku and the compaction; spends the boundary. */
async function act(
  $: EngineInterface,
  base: Omit<ContextSession, 'why' | 'boundary'>,
  moment: ContextMoment | null,
  boundary: ContextBoundary | null,
  defer?: ContextDefer
): Promise<ContextActResult | null> {
  const move = contextMoveOf({
    config: contextState.config,
    tokens: base.tokens,
    window: base.window,
    moment,
    isJudgeAllowed: contextState.judgeCalls < CONTEXT_JUDGE_BUDGET
  })
  if (move.act === 'none' || (move.act === 'ceiling' && contextState.isCeilingSpent)) {
    return null
  }
  if (move.act === 'ask') {
    contextState.judgeCalls += 1
  }
  const why = move.act === 'ceiling' ? 'ceiling' : move.moment
  const result = await judgeAndAct(
    $,
    contextState.config,
    { ...base, why, boundary },
    { phase: runtime.track.phase, task: contextTaskOf() },
    defer === undefined
      ? undefined
      : (compact) => defer(() => compact().then((done) => noteActed(done, why)))
  )
  return noteActed(result, why)
}

function noteActed(result: ContextActResult, why: string): ContextActResult {
  if (result.outcome === 'compacted') {
    contextState.summaryTokens = result.after ?? contextState.summaryTokens
  } else if (why === 'ceiling' && result.outcome !== 'deferred') {
    contextState.isCeilingSpent = true
  }
  return result
}

function armIdle($: EngineInterface, role: ContextRole, ttl: '5m' | '1h'): void {
  const seq = contextState.seq
  $.clock.after(TTL_MS[ttl] + IDLE_SLACK_MS, () => {
    if (seq !== contextState.seq || contextState.isColdJudged) {
      return
    }
    void (async () => {
      const now = await $.clock.now()
      if (isAskWaiting(now)) {
        return
      }
      const base = await contextSessionOf($, role, now)
      if (base !== null && !base.cache.warm) {
        contextState.isColdJudged = true
        await act($, base, 'idle', null)
      }
    })().catch(() => undefined)
  })
}

async function onTurnEnd($: EngineInterface): Promise<void> {
  const role = contextState.config.mode === 'off' ? null : await contextRoleOf($)
  const now = await $.clock.now()
  contextState.isTurnRunning = false
  contextState.seq += 1
  contextState.lastTurnEndAt = now
  contextState.isColdJudged = false
  // Why the boundary stays: the turn that reads the ask's answer closes the task instead.
  if (role === null || isAskWaiting(now)) {
    return
  }
  const base = await contextSessionOf($, role, now)
  if (base === null) {
    return
  }
  armIdle($, role, base.cache.ttl)
  const phase = runtime.track.phase
  const due = contextMomentOf({
    role,
    boundary: contextState.boundary[role],
    tokens: base.tokens,
    phase,
    lastPhase: contextState.lastPhase,
    isLeadWatching: contextState.isLeadWatching,
    leadIdleAskedAt: contextState.leadIdleAskedAt
  })
  contextState.lastPhase = phase ?? contextState.lastPhase
  const moment = due?.moment ?? null
  const boundary = due?.boundary ?? null
  contextState.boundary = { ...NO_BOUNDARY }
  const seq = contextState.seq
  $.clock.after(COMPACT_AFTER_MS, () => {
    if (seq !== contextState.seq) {
      return
    }
    if (boundary === 'lead-idle' && base.tokens >= contextState.config.floorTokens) {
      contextState.leadIdleAskedAt = base.tokens
    }
    void act($, base, moment, boundary).catch(() => undefined)
  })
}

/** A main turn ended; an aborted one means the person stepped in, so nothing moves. */
export function noteContextTurnEnd(
  $: EngineInterface,
  e: { agentId?: string; isAborted: boolean },
  isLeadWatching = false
): void {
  if (e.agentId !== undefined) {
    return
  }
  contextState.isLeadWatching = isLeadWatching
  if (e.isAborted) {
    contextState.isTurnRunning = false
    contextState.seq += 1
    return
  }
  void onTurnEnd($).catch(() => undefined)
}

export function noteContextTurnStart(agentId: string | undefined): void {
  if (agentId === undefined) {
    contextState.isTurnRunning = true
    contextState.seq += 1
  }
}

/** A turn about to start on a cold cache: the base to judge, or null when none is due. */
async function coldBaseOf($: EngineInterface) {
  if (
    contextState.config.mode === 'off' ||
    contextState.isTurnRunning ||
    contextState.isColdJudged
  ) {
    return null
  }
  if (contextState.lastTurnEndAt === null) {
    return null
  }
  const now = await $.clock.now()
  const role = await contextRoleOf($)
  if (role === null || isAskWaiting(now)) {
    return null
  }
  const base = await contextSessionOf($, role, now)
  if (base === null || base.cache.warm) {
    return null
  }
  contextState.isColdJudged = true
  return base
}

/**
 * Before the mod itself starts a turn (the lead watch's lines), from a timer: on a cold cache
 * Haiku decides whether to compact first, since the whole prefix is paid again anyway.
 */
export async function contextBeforeTurn($: EngineInterface): Promise<void> {
  const base = await coldBaseOf($)
  if (base !== null) {
    await act($, base, 'cold-cache', null)
  }
}

// Why a function: the lint rule reads `.fill(<object>)` as an array fill, and this one is the prompt box.
const draftOf = (text: string): { text: string } => ({ text })

/**
 * A prompt the person sent onto a cold cache. The engine refuses a compaction under the turn a
 * prompt hook holds, so when Haiku says compact the prompt is held, the conversation compacts on
 * the clock and the same text is sent again; if it cannot be, it goes back into the prompt box.
 * Returns the reason to hold it, or null to let it through.
 */
export async function contextHoldsPrompt(
  $: EngineInterface,
  e: { text: string; command?: unknown; isMeta?: true; attachments?: readonly unknown[] }
): Promise<string | null> {
  if (e.command !== undefined || e.isMeta === true || (e.attachments?.length ?? 0) > 0) {
    return null
  }
  const base = await coldBaseOf($)
  if (base === null) {
    return null
  }
  let held: string | null = null
  await act($, base, 'cold-cache', null, (compact) => {
    held = 'compacting first: the prompt cache is cold'
    $.clock.after(0, () => {
      void compact()
        .catch(() => undefined)
        .then(() => $.prompt.submit({ text: e.text }))
        .then((sent) =>
          sent.drop === undefined ? undefined : Promise.reject(new Error(sent.drop))
        )
        .catch(() => $.prompt.fill(draftOf(e.text)).catch(() => undefined))
    })
  })
  return held
}

/** Any compaction of the main conversation, Claude's, another plugin's or the person's, starts over. */
export function noteContextCompacted(): void {
  contextState.boundary = { ...NO_BOUNDARY }
  contextState.isCeilingSpent = false
  contextState.leadIdleAskedAt = null
}
