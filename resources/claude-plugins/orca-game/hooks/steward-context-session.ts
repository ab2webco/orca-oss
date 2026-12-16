import type { EngineInterface } from 'claude-code'

import { isLeadStarted } from './lead-started'
import { isPaneSession } from './pane-session'
import type { CacheEnv } from './steward-cache'
import { stewardCacheEnvOf } from './steward-cache-env'
import type { ContextSession } from './steward-context-act'
import { SUMMARY_TOKENS_DEFAULT } from './steward-context-cost'
import {
  ceilingOf,
  CONTEXT_STEWARD_DEFAULT,
  type ContextBoundary,
  type ContextRole,
  type ContextStewardConfig
} from './steward-context-rules'
import { isMember, runtime } from './steward-runtime'

// The context steward's session state and what it reads of the session at a moment (ORCA-1768).

const MINUTE = 60_000
const MESSAGE_PARTS = [
  'toolCallTokens',
  'toolResultTokens',
  'attachmentTokens',
  'assistantMessageTokens',
  'userMessageTokens',
  'redirectedContextTokens',
  'unattributedTokens'
] as const

/**
 * What survives any compaction: the breakdown's total less its Messages row (the system prompt,
 * tools, memory). Measured by the engine; 0 when the session does not itemize its messages.
 */
export function fixedPrefixOf(breakdown: unknown): number {
  if (typeof breakdown !== 'object' || breakdown === null) {
    return 0
  }
  const total: unknown = Reflect.get(breakdown, 'totalTokens')
  const parts: unknown = Reflect.get(breakdown, 'messageBreakdown')
  if (typeof total !== 'number' || typeof parts !== 'object' || parts === null) {
    return 0
  }
  const messages = MESSAGE_PARTS.map((key) => Reflect.get(parts, key)).reduce<number>(
    (sum, one) => sum + (typeof one === 'number' && one > 0 ? one : 0),
    0
  )
  return Math.max(0, total - messages)
}
export const TTL_MS = { '5m': 5 * MINUTE, '1h': 60 * MINUTE } as const
export const NO_BOUNDARY: Readonly<Record<ContextRole, ContextBoundary | null>> = {
  member: null,
  lead: null,
  pane: null
}

// Module state: one session; a hot reload starts it over from the next turn.
export const contextState = {
  config: CONTEXT_STEWARD_DEFAULT as ContextStewardConfig,
  /** Why per role: the tool call is judged before the turn end resolves whose session this is. */
  boundary: { ...NO_BOUNDARY } as Record<ContextRole, ContextBoundary | null>,
  /** The ceiling acts once per compaction, not on every turn past it, measured or failed. */
  isCeilingSpent: false,
  judgeCalls: 0,
  isTurnRunning: false,
  /** The mod ran the lead's watch when the last main turn ended. */
  isLeadWatching: false,
  /** Bumped at every main turn start and end, so an idle timer knows no turn came since. */
  seq: 0,
  lastTurnEndAt: null as number | null,
  /** The cache was judged since the last turn end, by the idle timer or a cold submit. */
  isColdJudged: false,
  lastPhase: null as string | null,
  leadIdleAskedAt: null as number | null,
  /** The last compaction's own size (its summary and kept messages), without the fixed prefix. */
  summaryTokens: SUMMARY_TOKENS_DEFAULT,
  tools: [] as string[],
  env: null as CacheEnv | null
}

/** Whose conversation this is; null for a nested `claude` or a session Orca did not launch. */
export async function contextRoleOf($: EngineInterface): Promise<ContextRole | null> {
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

/** The cache's TTL: the last write's when the steward saw one, else the login's. */
async function ttlOf($: EngineInterface): Promise<'5m' | '1h'> {
  contextState.env ??= await stewardCacheEnvOf($).catch(
    () => ({ login: 'subscription', ttl: '1h' }) as const
  )
  return runtime.cache.last?.ttl ?? contextState.env.ttl
}

/**
 * The context, window, ceiling and cache now. Why the turn end as the cache's clock: the last
 * request started a little before it, so a cache read as cold here has surely lapsed.
 */
export async function contextSessionOf(
  $: EngineInterface,
  role: ContextRole,
  now: number
): Promise<Omit<ContextSession, 'why' | 'boundary'> | null> {
  // Why the breakdown: context.window is the model's (1M), not the window Claude compacts against.
  const usage = await $.session.usage({ breakdown: 'summary' }).catch(() => null)
  const tokens = usage?.context.tokens
  if (tokens === undefined) {
    return null
  }
  const window = usage?.context.breakdown?.rawMaxTokens ?? usage?.context.window ?? 0
  const ttl = await ttlOf($)
  const since = contextState.lastTurnEndAt === null ? 0 : now - contextState.lastTurnEndAt
  return {
    role,
    tokens,
    window,
    ceiling: ceilingOf(contextState.config, window),
    cache: {
      warm: since < TTL_MS[ttl],
      ttl,
      minutes: Math.round(Math.abs(TTL_MS[ttl] - since) / MINUTE)
    },
    idleMinutes: Math.round(since / MINUTE),
    model: await $.session.model().catch(() => ''),
    summaryTokens: contextState.summaryTokens,
    fixedTokens: fixedPrefixOf(usage?.context.breakdown),
    tools: contextState.tools
  }
}

export const contextTaskOf = (): string =>
  runtime.ticket === null ? runtime.title : `${runtime.ticket} ${runtime.title}`.trim()
