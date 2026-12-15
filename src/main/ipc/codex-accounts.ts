import { releaseCodexChatsAfterAccountSwitch } from '../agent-session-adapter/codex-chat-create'
import { claudeStructuredSessions } from '../agent-session-adapter/claude-structured-session-registry'
import { ipcMain } from 'electron'
import type { CodexAccountAddTarget, CodexAccountService } from '../codex-accounts/service'
import type { CodexAccountSelectionTarget } from '../codex-accounts/runtime-selection'
import {
  getCodexPtyAccountOwner,
  listRecordedCodexPaneLanes
} from '../codex/codex-pane-account-registry'
import { forgetStaleCodexPanes, listStaleCodexPanes } from '../codex/codex-stale-pane-accounts'
import type { GlobalSettings } from '../../shared/global-settings-types'

export function registerCodexAccountHandlers(
  codexAccounts: CodexAccountService,
  getSettings?: () => GlobalSettings
): void {
  ipcMain.handle('codexAccounts:getLivePtyAccount', (_event, args: { ptyId?: unknown }) => {
    if (typeof args?.ptyId !== 'string') {
      return { known: false, accountId: null, customEndpoint: false }
    }
    return getCodexPtyAccountOwner(args.ptyId)
  })
  ipcMain.handle('codexAccounts:listStalePanes', (_event, args: { ptyIds?: unknown }) => {
    const settings = getSettings?.()
    if (!settings || !Array.isArray(args?.ptyIds)) {
      return []
    }
    return listStaleCodexPanes({
      ptyIds: args.ptyIds.filter((ptyId): ptyId is string => typeof ptyId === 'string'),
      settings,
      activeHostHomeRoute: codexAccounts.runtimeHomeService.getSelectedHostCodexHomeRoute()
    })
  })
  ipcMain.handle('codexAccounts:listRecordedPaneLanes', (_event, args: { ptyIds?: unknown }) => {
    if (!Array.isArray(args?.ptyIds)) {
      return {}
    }
    return listRecordedCodexPaneLanes(
      args.ptyIds.filter((ptyId): ptyId is string => typeof ptyId === 'string')
    )
  })
  ipcMain.handle('codexAccounts:forgetStalePanes', (_event, args: { ptyIds?: unknown }) => {
    if (!Array.isArray(args?.ptyIds)) {
      return
    }
    forgetStaleCodexPanes(args.ptyIds.filter((ptyId): ptyId is string => typeof ptyId === 'string'))
  })
  ipcMain.handle('codexAccounts:list', () => codexAccounts.listAccounts())
  ipcMain.handle('codexAccounts:add', (_event, args?: CodexAccountAddTarget) =>
    codexAccounts.addAccount(args)
  )
  ipcMain.handle(
    'codexAccounts:reauthenticate',
    (_event, args: { accountId: string; activateIfSelectionWasEmpty?: boolean }) =>
      codexAccounts.reauthenticateAccount(args.accountId, {
        activateIfSelectionWasEmpty: args.activateIfSelectionWasEmpty === true
      })
  )
  ipcMain.handle('codexAccounts:remove', (_event, args: { accountId: string }) =>
    codexAccounts.removeAccount(args.accountId)
  )
  ipcMain.handle(
    'codexAccounts:select',
    (_event, args: { accountId: string | null } & CodexAccountSelectionTarget) => {
      // Why: older renderer surfaces selected by account id only. Let the
      // service infer the account's runtime instead of treating missing
      // runtime as Windows/host and rejecting valid WSL accounts.
      const selected = args.runtime
        ? codexAccounts.selectAccountForTarget(args.accountId, args)
        : codexAccounts.selectAccount(args.accountId)
      // Why after: a Codex chat on the selection moves to it from its next turn, as upstream's chats do.
      void Promise.resolve(selected).then(
        () => releaseCodexChatsAfterAccountSwitch(claudeStructuredSessions),
        // Why: a refused selection moved no chat; the caller already gets the refusal.
        () => {}
      )
      return selected
    }
  )
}
