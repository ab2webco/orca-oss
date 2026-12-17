import { gameHostBusyRefusalOf } from '../../shared/orchestrator-game-host-capacity'
import type { GameHostLoad } from '../../shared/orchestrator-game-host-load'
import {
  gameHostStartBlockSkipOf,
  type GameHostStartBlock
} from '../../shared/orchestrator-game-host-start-block'
import type { GameAgent, OrchestratorGameState } from '../../shared/orchestrator-game-state'
import { pickGameMemberAccount } from '../../shared/orchestrator-game-account-pick'
import {
  gameAccountUsagesOf,
  isAutoPickableAccount
} from '../../shared/orchestrator-game-account-usage'
import {
  accountListEntriesOf,
  type RuntimeAccountsSnapshot
} from '../../shared/managed-account-list-entries'
import { ORCHESTRATION_WORKER_DONE_REVIEW_RUNTIME_CAPABILITY } from '../../shared/protocol-version'
import type { GameRemotePlacement } from './orchestrator-game-launch-options'
import type { HostCapabilitiesReader } from './orchestrator-game-review-host'

/** A paired host's managed accounts as its own Orca caches them; rejects when it does not answer. */
export type HostAccountsReader = (host: string) => Promise<RuntimeAccountsSnapshot>

/** Where the Codex reviewer starts and on which account, or why it cannot start anywhere (ORCA-1600). */
export type GameCodexReviewerPlacement =
  | { kind: 'host'; remote: GameRemotePlacement; account: string; why: string }
  | { kind: 'none'; why: string }

type Args = {
  state: OrchestratorGameState
  hosts: readonly GameHostLoad[]
  author: GameAgent
  key: string
  /** The Codex account --account named, by email or the host's id. */
  account: string | undefined
  capabilitiesOf: HostCapabilitiesReader
  accountsOf: HostAccountsReader
  now: number
  /** Hosts whose last member start stopped at agent startup, which the reviewer skips (ORCA-1798). */
  startBlocks?: ReadonlyMap<string, GameHostStartBlock>
}

const repoOn = (state: OrchestratorGameState, host: string): string | null => {
  const launch = state.hostCapacity?.find((row) => row.host === host)?.launch
  return launch?.kind === 'ready' ? `id:${launch.repo.id}` : null
}

const takesVerdict = async (args: Args, host: string): Promise<boolean> =>
  (await args.capabilitiesOf(host).catch(() => [] as readonly string[])).includes(
    ORCHESTRATION_WORKER_DONE_REVIEW_RUNTIME_CAPABILITY
  )

// Why another provider's email is fine: a Claude author's login is no Codex login, even at one address.
const authorCodexEmail = (author: GameAgent): string | null =>
  author.account?.provider === 'codex' ? author.account.email.toLowerCase() : null

/** The Codex account this host would run the reviewer on, or the reason it has none. */
async function codexAccountOn(
  args: Args,
  host: string
): Promise<{ email: string } | { gap: string }> {
  const snapshot = await args.accountsOf(host).catch((error: unknown) => error as Error)
  if (snapshot instanceof Error) {
    return { gap: `did not list its accounts (${snapshot.message})` }
  }
  const author = authorCodexEmail(args.author)
  const entries = accountListEntriesOf(snapshot).filter(
    (entry) =>
      entry.provider === 'codex' &&
      isAutoPickableAccount(entry) &&
      entry.email.toLowerCase() !== author
  )
  const named = args.account?.toLowerCase()
  const usages = gameAccountUsagesOf({ entries, provider: 'codex', agents: args.state.agents })
  const pool = named
    ? usages.filter((one) => one.id === args.account || one.email.toLowerCase() === named)
    : usages
  if (pool.length === 0) {
    return { gap: named ? `has no usable Codex account ${args.account}` : 'has no Codex account' }
  }
  const pick = pickGameMemberAccount(pool, args.now)
  if (pick.kind === 'account') {
    return { email: pick.account.email }
  }
  // Why a named one may run unread: the person chose it, as with game launch --account.
  if (pick.kind === 'unverified') {
    return named
      ? { email: pick.accounts[0]!.email }
      : {
          gap: `has no usage reading for ${pick.accounts.map((one) => one.email).join(', ')}; name one with --account to use it anyway`
        }
  }
  return { gap: 'has no Codex account with quota left' }
}

/**
 * The Codex reviewer runs only on a paired host with room, the verdict capability and a Codex
 * account with quota, never on this Orca; with none it says why, for the single-provider fallback (ORCA-1600).
 */
export async function gameCodexReviewerPlacementOf(
  args: Args
): Promise<GameCodexReviewerPlacement> {
  const capacity = args.state.hostCapacity ?? []
  const candidates = args.hosts
    .filter((one) => one.status === 'ok' && one.host !== 'local')
    .filter((one) => repoOn(args.state, one.host) !== null && one.free > 0)
    .filter((one) => gameHostBusyRefusalOf(capacity, one.host, args.key) === null)
    .sort((a, b) => b.free - a.free)
  const skipped: string[] = []
  for (const one of candidates) {
    const startBlock = args.startBlocks?.get(one.host)
    if (startBlock) {
      skipped.push(gameHostStartBlockSkipOf(startBlock))
      continue
    }
    if (!(await takesVerdict(args, one.host))) {
      skipped.push(`${one.host} does not take a reviewer's verdict`)
      continue
    }
    const account = await codexAccountOn(args, one.host)
    if ('email' in account) {
      return {
        kind: 'host',
        remote: { on: one.host, repo: repoOn(args.state, one.host)! },
        account: account.email,
        why: `on ${one.host}, a paired host with room and a Codex account with quota`
      }
    }
    skipped.push(`${one.host} ${account.gap}`)
  }
  const none = candidates.length === 0 ? ['no paired host with this project has room'] : skipped
  return { kind: 'none', why: none.join('; ') }
}
