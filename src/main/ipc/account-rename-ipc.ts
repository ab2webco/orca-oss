import { ipcMain } from 'electron'
import type { ClaudeAccountService } from '../claude-accounts/service'
import type { CodexAccountService } from '../codex-accounts/service'

type RenameArgs = { accountId: string; displayName: string | null }

/** Upstream's account renames; kept apart from the account handlers other work also edits. */
export function registerAccountRenameHandlers(
  claudeAccounts: Pick<ClaudeAccountService, 'renameAccount'>,
  codexAccounts: Pick<CodexAccountService, 'renameAccount'>
): void {
  ipcMain.removeHandler('claudeAccounts:rename')
  ipcMain.removeHandler('codexAccounts:rename')
  ipcMain.handle('claudeAccounts:rename', (_event, args: RenameArgs) =>
    claudeAccounts.renameAccount(args.accountId, args.displayName)
  )
  ipcMain.handle('codexAccounts:rename', (_event, args: RenameArgs) =>
    codexAccounts.renameAccount(args.accountId, args.displayName)
  )
}
