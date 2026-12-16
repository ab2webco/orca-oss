import type { GlobalSettings } from '../../shared/global-settings-types'
import type { ClaudeManagedAccount } from '../../shared/managed-account-types'

export type ClaudeLegacySlotUseSettings = Pick<
  GlobalSettings,
  | 'claudeManagedAccounts'
  | 'activeClaudeManagedAccountId'
  | 'activeClaudeManagedAccountIdsByRuntime'
>

// Why: the CLI ranks the vault's token above any stored login (ORCA-1430), and a custom
// endpoint reads its own key from the vault's settings.json env with no keychain seed
// (seedInjectedHostAccountKeychain), so neither reads `Claude Code-credentials`.
function authenticatesWithoutMachineWideLogin(account: ClaudeManagedAccount): boolean {
  return (
    account.authMethod === 'custom-endpoint' ||
    account.tokenOnly === true ||
    account.longLivedTokenSetAt != null
  )
}

/**
 * Whether Orca has no use for the machine-wide Claude login: every managed account launches on
 * a long-lived token or a custom endpoint. The host selection does not count: an owner who keeps
 * only long-lived tokens never needs that /login, even on System default (ORCA-1680). With no
 * managed account the machine-wide login is the only one, so the dialog stays.
 */
export function isClaudeMachineWideSlotUnusedByOrca(
  settings: ClaudeLegacySlotUseSettings
): boolean {
  const accounts = settings.claudeManagedAccounts ?? []
  return accounts.length > 0 && accounts.every(authenticatesWithoutMachineWideLogin)
}
