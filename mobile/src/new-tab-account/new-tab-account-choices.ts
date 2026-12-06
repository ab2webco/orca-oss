import type { GameAccountProvider } from '../../../src/shared/orchestrator-game-member-agent'
import type { TuiAgent } from '../../../src/shared/tui-agent'
import { claudeTokenVerified } from '../accounts/claude-token-account'
import type { AccountsSnapshot } from '../components/accounts-snapshot'
import { addMemberAccountsOf, type AddMemberAccount } from '../new-tab-team/add-member-options'

export type NewTabAccountChoices = {
  provider: GameAccountProvider
  accounts: AddMemberAccount[]
  /** The account the host launches on when the phone sends none (pin, then global, then pick); a best guess, since the phone cannot see the worktree pin. */
  defaultId: string | null
}

const PROVIDER_OF_AGENT: Partial<Record<TuiAgent, GameAccountProvider>> = {
  claude: 'claude',
  'claude-agent-teams': 'claude',
  codex: 'codex'
}

export const newTabAccountProviderOf = (agent: TuiAgent | undefined): GameAccountProvider | null =>
  agent ? (PROVIDER_OF_AGENT[agent] ?? null) : null

/** Host accounts a phone tab can start on: a Claude account only with a verified long-lived token, since a phone cannot /login. */
export function newTabAccountChoicesOf(
  snapshot: AccountsSnapshot,
  provider: GameAccountProvider,
  now: number
): NewTabAccountChoices {
  const usable =
    provider === 'claude'
      ? snapshot.claude.accounts.filter(
          (account) =>
            (account.managedAuthRuntime ?? 'host') === 'host' &&
            account.longLivedTokenSetAt != null &&
            claudeTokenVerified(snapshot.rateLimits, account.id)
        )
      : snapshot.codex.accounts.filter(
          (account) => (account.managedHomeRuntime ?? 'host') === 'host'
        )
  const ids = new Set(usable.map((account) => account.id))
  const scoped: AccountsSnapshot = {
    ...snapshot,
    [provider]: {
      ...snapshot[provider],
      accounts: usable
    }
  }
  const picked = addMemberAccountsOf(scoped, provider, now)
  const selection =
    snapshot[provider].activeAccountIdsByRuntime?.host ?? snapshot[provider].activeAccountId
  return {
    provider,
    accounts: picked.accounts,
    defaultId: selection && ids.has(selection) ? selection : picked.defaultId
  }
}

/** The ids a create request carries: none for the host default, so the worktree pin still wins. */
export function newTabAccountParamsOf(
  provider: GameAccountProvider | null,
  chosenId: string | null
): { claudeAccountId?: string; codexAccountId?: string } {
  if (!provider || !chosenId) {
    return {}
  }
  return provider === 'claude' ? { claudeAccountId: chosenId } : { codexAccountId: chosenId }
}
