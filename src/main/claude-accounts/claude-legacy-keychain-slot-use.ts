import type { GlobalSettings } from '../../shared/global-settings-types'
import type { ClaudeManagedAccount } from '../../shared/managed-account-types'
import { getSelectedClaudeAccountIdForTarget } from './runtime-selection'

export type ClaudeLegacySlotUseSettings = Pick<
  GlobalSettings,
  | 'claudeManagedAccounts'
  | 'activeClaudeManagedAccountId'
  | 'activeClaudeManagedAccountIdsByRuntime'
>

// Why: the CLI ranks the vault's token above any stored login, so such an account never
// reads the machine-wide `Claude Code-credentials` item (ORCA-1430).
function launchesOnLongLivedToken(account: ClaudeManagedAccount): boolean {
  return account.tokenOnly === true || account.longLivedTokenSetAt != null
}

/**
 * Whether Orca has no use for the machine-wide Claude login: every managed account launches on
 * a long-lived token and the host selection is one of them, not the system default.
 */
export function isClaudeMachineWideSlotUnusedByOrca(
  settings: ClaudeLegacySlotUseSettings
): boolean {
  const accounts = settings.claudeManagedAccounts ?? []
  if (accounts.length === 0 || !accounts.every(launchesOnLongLivedToken)) {
    return false
  }
  const hostAccountId = getSelectedClaudeAccountIdForTarget(settings, { runtime: 'host' })
  return hostAccountId !== null && accounts.some((account) => account.id === hostAccountId)
}
