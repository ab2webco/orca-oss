import type { GlobalSettings } from '../../shared/global-settings-types'
import type { ClaudeManagedAccount } from '../../shared/managed-account-types'
import { getSelectedClaudeAccountIdForTarget } from './runtime-selection'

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
 * a long-lived token or a custom endpoint, and the host selection is one of them. A system-default
 * selection keeps the dialog: unpinned terminals then launch with no CLAUDE_CONFIG_DIR and the CLI
 * reads the machine-wide item, so "Don't show again" is the answer there.
 */
export function isClaudeMachineWideSlotUnusedByOrca(
  settings: ClaudeLegacySlotUseSettings
): boolean {
  const accounts = settings.claudeManagedAccounts ?? []
  if (accounts.length === 0 || !accounts.every(authenticatesWithoutMachineWideLogin)) {
    return false
  }
  const hostAccountId = getSelectedClaudeAccountIdForTarget(settings, { runtime: 'host' })
  return hostAccountId !== null && accounts.some((account) => account.id === hostAccountId)
}
