import type { GlobalSettings } from '../../shared/global-settings-types'
import { getVaultDefaultClaudeAccount } from './claude-vault-default'

type ChatConfigDirSettings = Pick<
  GlobalSettings,
  | 'claudeManagedAccounts'
  | 'activeClaudeManagedAccountId'
  | 'activeClaudeManagedAccountIdsByRuntime'
>

/**
 * The config dir a host chat for `accountId` launches Claude with, read without any launch work:
 * a pinned account's vault, else a long-lived-token default's vault, else the shared runtime dir.
 * Null for a pin this host cannot launch, since its launch fails rather than using another dir.
 */
export function hostClaudeChatConfigDir(
  settings: ChatConfigDirSettings,
  accountId: string | null,
  runtimeConfigDir: () => string
): string | null {
  const account = accountId
    ? settings.claudeManagedAccounts.find((entry) => entry.id === accountId)
    : getVaultDefaultClaudeAccount(settings, { runtime: 'host' })
  if (accountId && (!account || account.managedAuthRuntime === 'wsl')) {
    return null
  }
  return account?.managedAuthPath || runtimeConfigDir()
}
