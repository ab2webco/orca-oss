import type { AccountListEntry } from './managed-account-list-entries'
import { claudeSignInBlocksLaunch } from './claude-login-end-notice'
import { EXHAUSTED_USED_PERCENT } from './rate-limit-exhausted-window'
import type {
  GameAccountStop,
  GameAccountUsage,
  GameQuotaWindow
} from './orchestrator-game-account-pick'
import { ticketOfMember } from './orchestrator-game-fleet-verbs'
import type { GameAccountProvider } from './orchestrator-game-member-agent'
import type { GameAgent, GameMemberAccount } from './orchestrator-game-state'

/** Tickets of members launched in this same command, by account id, not yet in game.state. */
export type GameLaunchedOnAccount = Map<string, string[]>

const windowOf = (
  window: { usedPercent: number; resetsAt: number | null } | null | undefined
): GameQuotaWindow | null =>
  window ? { usedPercent: window.usedPercent, resetsAt: window.resetsAt } : null

const REMOTE_ACCOUNT_ID_PREFIX = 'remote:'

/** The home-side id of a paired-host member's account; the host keeps its own ids (ORCA-798). */
export function remoteGameAccountIdOf(environmentId: string, email: string): string {
  return `${REMOTE_ACCOUNT_ID_PREFIX}${environmentId}:${email}`
}

// Why the email for a paired host's member: its id is home-side, but the quota belongs to the account (ORCA-1539).
function runsOnAccount(
  account: GameMemberAccount,
  entry: { provider: GameAccountProvider; id: string; email: string }
): boolean {
  return (
    account.id === entry.id ||
    (account.id.startsWith(REMOTE_ACCOUNT_ID_PREFIX) &&
      account.provider === entry.provider &&
      account.email.toLowerCase() === entry.email.toLowerCase())
  )
}

/** Each member's ticket (or name) running on this account, here or on a paired host. */
function gameMembersOnAccountOf(
  agents: readonly GameAgent[],
  entry: { provider: GameAccountProvider; id: string; email: string }
): string[] {
  return agents.flatMap((agent) =>
    agent.isMember && !agent.isLeader && agent.account && runsOnAccount(agent.account, entry)
      ? [ticketOfMember(agent) ?? agent.displayName ?? agent.paneKey]
      : []
  )
}

/** Accounts `accounts: auto` may pick: on this host, Anthropic or OpenAI sign-ins, not known broken. */
export function isAutoPickableAccount(entry: AccountListEntry): boolean {
  return (
    entry.runtime === 'host' &&
    entry.authMethod !== 'custom-endpoint' &&
    (entry.provider === 'claude'
      ? !claudeSignInBlocksLaunch(entry)
      : entry.auth?.state !== 'failed')
  )
}

/**
 * Whether the account proved, after the member stopped, that the stop no longer holds (ORCA-1487):
 * a login that works again, or a reading with quota back. Why never for spend: no reading counts it.
 */
function recoveredSinceStop(
  limit: NonNullable<GameAgent['limit']>,
  stoppedAt: number | undefined,
  entry: AccountListEntry | undefined
): boolean {
  if (stoppedAt === undefined || !entry || limit.spend) {
    return false
  }
  const quota = entry.quota
  const readAfter = quota?.status === 'ok' && quota.updatedAt > stoppedAt ? quota : null
  if (limit.loggedOut) {
    const auth = entry.auth
    return (
      readAfter !== null ||
      (auth?.state === 'authenticated' && auth.checkedAt !== null && auth.checkedAt > stoppedAt)
    )
  }
  const windows = readAfter
    ? [readAfter.session, readAfter.weekly, readAfter.monthly ?? null].filter((one) => one !== null)
    : []
  return windows.length > 0 && windows.every((one) => one.usedPercent < EXHAUSTED_USED_PERCENT)
}

/** The latest limit a member stopped on, by the account id it runs on, unless the account recovered since. */
function stoppedByAccountOf(
  agents: readonly GameAgent[],
  entries: readonly AccountListEntry[]
): Map<string, GameAccountStop> {
  const byAccount = new Map<string, GameAccountStop>()
  for (const agent of agents) {
    if (
      agent.isMember &&
      !agent.isLeader &&
      agent.account &&
      agent.limit &&
      !recoveredSinceStop(
        agent.limit,
        agent.hookAt,
        entries.find((entry) => entry.id === agent.account?.id)
      )
    ) {
      const seen = byAccount.get(agent.account.id)
      const resetsAt =
        seen === undefined
          ? agent.limit.resetsAt
          : seen.resetsAt === null || agent.limit.resetsAt === null
            ? null
            : Math.max(seen.resetsAt, agent.limit.resetsAt)
      const loggedOut = seen?.loggedOut === true || agent.limit.loggedOut === true
      byAccount.set(agent.account.id, loggedOut ? { resetsAt: null, loggedOut } : { resetsAt })
    }
  }
  return byAccount
}

/** A host-held `claude setup-token` the models check accepted; an older host never sends the check. */
export function hasVerifiedLongLivedToken(entry: AccountListEntry): boolean {
  return entry.longLivedToken === true && entry.auth?.token?.state === 'verified'
}

/** Whether the project's `orchestrator.accounts` list (emails or ids) allows this account. */
export function isAllowedGameAccount(
  entry: { id: string; email: string },
  allowed: readonly string[] | undefined
): boolean {
  return (
    allowed === undefined ||
    allowed.some((one) => one === entry.id || one.toLowerCase() === entry.email.toLowerCase())
  )
}

export function gameAccountUsagesOf(args: {
  entries: readonly AccountListEntry[]
  provider: GameAccountProvider
  agents: readonly GameAgent[]
  launched?: GameLaunchedOnAccount
  allowed?: readonly string[]
}): GameAccountUsage[] {
  const stopped = stoppedByAccountOf(args.agents, args.entries)
  return args.entries
    .filter(
      (entry) => entry.provider === args.provider && isAllowedGameAccount(entry, args.allowed)
    )
    .map((entry) => {
      // Why: 'unavailable' means the provider reports no quota for it, which is no reading at all.
      const quota = entry.quota?.status === 'unavailable' ? null : entry.quota
      return {
        provider: entry.provider,
        id: entry.id,
        email: entry.email,
        session: windowOf(quota?.session),
        weekly: windowOf(quota?.weekly),
        members: [
          ...gameMembersOnAccountOf(args.agents, entry),
          ...(args.launched?.get(entry.id) ?? [])
        ],
        ...(stopped.has(entry.id) ? { stopped: stopped.get(entry.id) } : {}),
        ...(hasVerifiedLongLivedToken(entry) ? { tokenVerified: true as const } : {})
      }
    })
}

/** Another host's 5h and 7d reading of an account, matched by provider and email (ORCA-1028). */
export type GameAccountReading = {
  provider: GameAccountProvider
  email: string
  session: GameQuotaWindow | null
  weekly: GameQuotaWindow | null
}

/** This host's readings of one provider's accounts, for a paired host whose cache is empty. */
export function gameAccountReadingsOf(
  entries: readonly AccountListEntry[],
  provider: GameAccountProvider
): GameAccountReading[] {
  return gameAccountUsagesOf({ entries, provider, agents: [] })
    .filter((usage) => usage.session !== null || usage.weekly !== null)
    .map(({ email, session, weekly }) => ({ provider, email, session, weekly }))
}

// Why only gaps: quota belongs to the account, not the host, so another host's reading is valid, but this host's own is fresher.
export function withSharedGameReadings(
  usages: readonly GameAccountUsage[],
  readings: readonly GameAccountReading[] | undefined
): GameAccountUsage[] {
  return usages.map((usage) => {
    if (usage.session !== null || usage.weekly !== null) {
      return usage
    }
    const shared = readings?.find(
      (reading) =>
        reading.provider === usage.provider &&
        reading.email.toLowerCase() === usage.email.toLowerCase()
    )
    return shared ? { ...usage, session: shared.session, weekly: shared.weekly } : usage
  })
}
