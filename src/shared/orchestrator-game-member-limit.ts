import { detectAgentRateLimitOutput } from './agent-rate-limit-detection'
import { accountProviderOfAgent, type GameAccountProvider } from './orchestrator-game-member-agent'
import type { GameAgent } from './orchestrator-game-state'
import {
  EXHAUSTED_USED_PERCENT,
  findUnresetExhaustedWindow,
  getAccountQuotaWindows
} from './rate-limit-exhausted-window'
import type { ProviderRateLimits, RateLimitState } from './rate-limit-types'

/** A member stopped by its account's usage limit; `resetsAt` is Unix ms, null when unknown. */
export type GameMemberLimit = { resetsAt: number | null; spend?: true; loggedOut?: true }

// Why: a spend cap is billed money, which the 5h and 7d readings never count (ORCA-896).
const SPEND_LIMIT_TEXT =
  /\b(?:hit|reached|exceeded)\b[\s\S]{0,60}?\b(?:spend(?:ing)?|billing|credit)\s+limit\b|\/usage-credits\b/i

// Why the last lines only: the agent prints it just above its prompt, and older output can quote it.
const LOGGED_OUT_TAIL_LINES = 12
const LOGGED_OUT_TEXT =
  /\b(?:not logged in|invalid api key|oauth token (?:has )?(?:expired|been revoked|revoked))\b[^\n]{0,40}?please run \/login\b|\bplease log out and sign in again\b/i

const isLoggedOutTail = (tail: string): boolean =>
  LOGGED_OUT_TEXT.test(tail.split('\n').slice(-LOGGED_OUT_TAIL_LINES).join('\n'))

// Why: a turn that dies on a logout fires no Stop hook, so its row stays working (ORCA-923).
export const GAME_MEMBER_STALLED_WORKING_MS = 60_000

// Why 5h: the shortest usage window; past it an unprinted reset is retried, and a new stop marks it again (ORCA-1487).
export const GAME_MEMBER_UNKNOWN_RESET_MS = 5 * 3_600_000

/** A working member whose hooks went silent long enough that its tail is worth reading. */
export const isStalledWorking = (state: GameAgent['state'], hookQuietMs: number | null): boolean =>
  state === 'working' && hookQuietMs !== null && hookQuietMs >= GAME_MEMBER_STALLED_WORKING_MS

/** A logged-out member waits on a person, whatever its stale hook row says. */
export const gameMemberStateOf = <S extends string>(state: S, limit: GameMemberLimit | null): S =>
  limit?.loggedOut && state === 'working' ? ('waiting' as S) : state

/** The usage reading Orca holds for one managed account, active or cached. */
export function accountLimitsOf(
  state: Pick<
    RateLimitState,
    'claude' | 'codex' | 'inactiveClaudeAccounts' | 'inactiveCodexAccounts'
  >,
  provider: GameAccountProvider,
  accountId: string,
  activeAccountId: string | null
): ProviderRateLimits | null {
  if (accountId === activeAccountId) {
    return state[provider]
  }
  const cached = provider === 'claude' ? state.inactiveClaudeAccounts : state.inactiveCodexAccounts
  return cached.find((usage) => usage.accountId === accountId)?.rateLimits ?? null
}

/** The newer of two readings of one account; a pane's own status line can be ahead of Orca's cache. */
export function freshestLimitsOf(
  cached: ProviderRateLimits | null,
  pane: ProviderRateLimits | null
): ProviderRateLimits | null {
  if (!cached || !pane) {
    return cached ?? pane
  }
  return pane.updatedAt >= cached.updatedAt ? pane : cached
}

const hasQuota = (limits: ProviderRateLimits): boolean => {
  const windows = getAccountQuotaWindows(limits)
  return (
    limits.status === 'ok' &&
    windows.length > 0 &&
    windows.every((window) => window.usedPercent < EXHAUSTED_USED_PERCENT)
  )
}

/** Whether a member that stopped did so on its account's usage limit, and until when. */
export function gameMemberLimitOf(args: {
  state: GameAgent['state']
  agentType: string | null
  accountLimits: ProviderRateLimits | null
  terminalTail: string | null
  now: number
  /** Ms since the member's last hook event; null when unknown. */
  hookQuietMs?: number | null
}): GameMemberLimit | null {
  const provider = accountProviderOfAgent(args.agentType)
  if (provider === null) {
    return null
  }
  // Why first: a logged-out account has no usable reading, and only a person can log it back in.
  const loggedOut = args.terminalTail !== null && isLoggedOutTail(args.terminalTail)
  // Why not while working: a member still making progress is not stopped, whatever a reading says.
  if (args.state === 'working') {
    return loggedOut && isStalledWorking(args.state, args.hookQuietMs ?? null)
      ? { resetsAt: null, loggedOut: true }
      : null
  }
  if (loggedOut) {
    return { resetsAt: null, loggedOut: true }
  }
  const exhausted = args.accountLimits
    ? findUnresetExhaustedWindow(args.accountLimits, args.now)
    : null
  if (exhausted) {
    return { resetsAt: exhausted.resetsAt }
  }
  const pastUnknownReset = (args.hookQuietMs ?? 0) >= GAME_MEMBER_UNKNOWN_RESET_MS
  const said =
    !pastUnknownReset &&
    args.terminalTail !== null &&
    detectAgentRateLimitOutput(provider, args.terminalTail, { tail: '' })
  if (said && SPEND_LIMIT_TEXT.test(args.terminalTail ?? '')) {
    return { resetsAt: null, spend: true }
  }
  // Why: like Orca's auto-switch, text on screen is stale once its account verifiably has quota.
  return said && !(args.accountLimits && hasQuota(args.accountLimits)) ? { resetsAt: null } : null
}
