import { ipcMain, webContents } from 'electron'
import type { LinkPreviewResult } from '../../shared/browser/link-preview'
import { claudeStructuredSessions } from '../agent-session-adapter/claude-structured-session-registry'
import { getLinkPreview } from '../link-preview/link-preview'
import {
  isInstalledBundleReplaced,
  recordLaunchBundleIdentity
} from '../startup/quit/installed-bundle-replacement'

const CHANNELS = [
  'app:isInstalledBundleReplaced',
  'app:holdsStructuredAgentSessions',
  'linkPreview:get'
] as const

let heldRecipientId: number | null = null
let stopHeldRelay: (() => void) | null = null

/** The main window's renderer, which mirrors this machine's structured chats. */
export function setStructuredSessionsHeldRecipient(webContentsId: number | null): void {
  heldRecipientId = webContentsId
}

function isWindowRenderer(sender: Electron.WebContents): boolean {
  return !sender.isDestroyed() && sender.getType() === 'window'
}

function linkPreviewUrl(rawArgs: unknown): string | null {
  if (rawArgs && typeof rawArgs === 'object' && 'url' in rawArgs) {
    return typeof rawArgs.url === 'string' ? rawArgs.url : null
  }
  return null
}

/** The app members upstream v1.4.304's copied chat reads: bundle swaps, held chats, link cards. */
export function registerChatSurfaceAppHandlers(): void {
  recordLaunchBundleIdentity()
  for (const channel of CHANNELS) {
    ipcMain.removeHandler(channel)
  }
  ipcMain.handle(
    'app:isInstalledBundleReplaced',
    (event) => isWindowRenderer(event.sender) && isInstalledBundleReplaced()
  )
  ipcMain.handle('app:holdsStructuredAgentSessions', () => claudeStructuredSessions.holdsSessions())
  ipcMain.handle(
    'linkPreview:get',
    async (_event, rawArgs: unknown): Promise<LinkPreviewResult> => {
      const url = linkPreviewUrl(rawArgs)
      return url ? getLinkPreview({ url }) : { kind: 'unavailable' }
    }
  )
  stopHeldRelay?.()
  stopHeldRelay = claudeStructuredSessions.onHeldChanged((held) => {
    const recipient = heldRecipientId === null ? undefined : webContents.fromId(heldRecipientId)
    if (recipient && !recipient.isDestroyed()) {
      recipient.send('app:structuredAgentSessionsHeldChanged', held)
    }
  })
}
