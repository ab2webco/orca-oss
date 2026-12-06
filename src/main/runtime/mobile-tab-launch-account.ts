import type { AccountListEntry } from '../../shared/managed-account-list-entries'
import { pickGameMemberAccount } from '../../shared/orchestrator-game-account-pick'
import {
  gameAccountUsagesOf,
  isAutoPickableAccount
} from '../../shared/orchestrator-game-account-usage'
import type { TuiAgent } from '../../shared/tui-agent'

export type MobileTabLaunchAccount = { claudeAccountId?: string; codexAccountId?: string }

type Provider = 'claude' | 'codex'

const PROVIDER_OF_AGENT: Partial<Record<TuiAgent, Provider>> = {
  claude: 'claude',
  'claude-agent-teams': 'claude',
  codex: 'codex'
}

const idKeyOf = (provider: Provider): keyof MobileTabLaunchAccount =>
  provider === 'claude' ? 'claudeAccountId' : 'codexAccountId'

/**
 * The managed account a phone-created agent tab launches on (ORCA-1592): the phone's choice,
 * else the worktree pin, else the global selection, else the member pick. Never the shared login while a usable managed account exists, since a phone cannot /login.
 */
export function mobileTabLaunchAccountOf(args: {
  agent: TuiAgent | undefined
  explicit: MobileTabLaunchAccount
  /** Not SSH and not WSL: managed accounts live on this host only. */
  hostLocal: boolean
  worktreePin: Record<Provider, string | null>
  globalActiveId: Record<Provider, string | null>
  /** null when this runtime has no account services (headless serve). */
  entries: readonly AccountListEntry[] | null
  now: number
}): MobileTabLaunchAccount {
  const provider = args.agent ? PROVIDER_OF_AGENT[args.agent] : undefined
  const other = provider === 'claude' ? 'codexAccountId' : 'claudeAccountId'
  const hasExplicit = Boolean(args.explicit.claudeAccountId || args.explicit.codexAccountId)
  if (hasExplicit && (!provider || args.explicit[other])) {
    throw new Error(`${args.agent ?? 'This tab'} cannot launch on that managed account.`)
  }
  if (hasExplicit && !args.hostLocal) {
    throw new Error('A managed account applies only to a workspace on this host, not SSH or WSL.')
  }
  if (!provider || !args.hostLocal) {
    return {}
  }
  const key = idKeyOf(provider)
  const explicit = args.explicit[key]
  if (explicit) {
    return { [key]: explicit }
  }
  // Why explicit: a global selection launches on the shared home with the account's stored
  // OAuth login, which can expire; an explicit id starts in the account's vault with its token.
  const selected = args.worktreePin[provider] ?? args.globalActiveId[provider]
  if (selected) {
    return { [key]: selected }
  }
  if (!args.entries) {
    return {}
  }
  const usages = gameAccountUsagesOf({
    entries: args.entries.filter(isAutoPickableAccount),
    provider,
    agents: []
  })
  const pick = pickGameMemberAccount(usages, args.now)
  if (pick.kind === 'account') {
    return { [key]: pick.account.id }
  }
  // Why: a verified token near its limit still starts; the expired shared login never does.
  const token = usages.find((usage) => usage.tokenVerified === true)
  return token ? { [key]: token.id } : {}
}
