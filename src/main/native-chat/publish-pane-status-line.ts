import type { BrowserWindow } from 'electron'
import type { ClaudeStatusLineRateLimits } from '../../shared/claude-statusline-rate-limits'
import {
  NATIVE_CHAT_PANE_STATUS_LINE_CHANNEL,
  nativeChatPaneStatusLineOf
} from '../../shared/native-chat-pane-status-line'
import { resolveManagedClaudeAccountIdFromConfigDir } from '../claude-accounts/managed-config-dir-account'
import { nativeChatPaneStatusLineFeed } from './pane-status-line-feed'

/** Records a pane's status-line report and pushes it to the chat footer (ORCA-1687). */
export function publishNativeChatPaneStatusLine(
  event: ClaudeStatusLineRateLimits,
  managedRoot: string | null,
  window: Pick<BrowserWindow, 'isDestroyed' | 'webContents'> | null,
  now: number = Date.now()
): void {
  const line = nativeChatPaneStatusLineOf(
    event,
    resolveManagedClaudeAccountIdFromConfigDir(event.configDir, managedRoot),
    now
  )
  if (!line) {
    return
  }
  nativeChatPaneStatusLineFeed.record(line)
  if (window && !window.isDestroyed()) {
    window.webContents.send(NATIVE_CHAT_PANE_STATUS_LINE_CHANNEL, line)
  }
}
