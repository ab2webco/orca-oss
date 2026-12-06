import type { GlobalSettings } from '../../shared/global-settings-types'
import type { ClaudeManagedAccount } from '../../shared/managed-account-types'
import { launchesOnLongLivedToken } from './claude-long-lived-token'
import {
  getSelectedClaudeAccountIdForTarget,
  normalizeClaudeAccountSelectionTarget,
  type ClaudeAccountSelectionTarget
} from './runtime-selection'

type VaultDefaultSettings = Pick<
  GlobalSettings,
  | 'claudeManagedAccounts'
  | 'activeClaudeManagedAccountId'
  | 'activeClaudeManagedAccountIdsByRuntime'
>

/**
 * The host default account whose plain launches run on its own vault, as a pinned launch does,
 * because its long-lived token outlives the stored login copied into ~/.claude (ORCA-1599).
 * Null for a pinned launch, a WSL launch (already isolated by its own config dir) or any other default.
 */
export function getVaultDefaultClaudeAccount(
  settings: VaultDefaultSettings,
  target: ClaudeAccountSelectionTarget | undefined
): ClaudeManagedAccount | null {
  if (
    target?.overrideAccountId ||
    normalizeClaudeAccountSelectionTarget(target).runtime !== 'host'
  ) {
    return null
  }
  const accountId = getSelectedClaudeAccountIdForTarget(settings, target)
  const account = settings.claudeManagedAccounts.find((entry) => entry.id === accountId)
  if (
    !account ||
    account.authMethod === 'custom-endpoint' ||
    account.managedAuthRuntime === 'wsl'
  ) {
    return null
  }
  return launchesOnLongLivedToken(account) ? account : null
}

/** The launch target with the vault default as its account, or the target unchanged. */
export function withVaultDefaultClaudeAccount(
  settings: VaultDefaultSettings,
  target: ClaudeAccountSelectionTarget | undefined
): ClaudeAccountSelectionTarget | undefined {
  const account = getVaultDefaultClaudeAccount(settings, target)
  return account ? { ...target, overrideAccountId: account.id } : target
}

/** A token-only default has no stored login, so the shared ~/.claude keeps the system login. */
export function isTokenOnlyVaultDefault(
  settings: VaultDefaultSettings,
  target: ClaudeAccountSelectionTarget | undefined
): boolean {
  return getVaultDefaultClaudeAccount(settings, target)?.tokenOnly === true
}
