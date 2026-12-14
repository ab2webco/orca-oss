import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { clipboard, ipcMain } from 'electron'
import { agentSessionPastedTextName } from '../../../shared/agent-session/agent-session-attachments'
import { clipboardFormatsIncludeImage } from '../../../shared/clipboard/clipboard-image'
import type { ReadClipboardPasteContentOptions } from '../../../shared/clipboard/clipboard-paste-content'
import { assertClipboardTextWithinLimit } from '../../../shared/clipboard/clipboard-text'
import {
  nativeChatPasteFolder,
  restoreNativeChatPastes
} from '../../native-chat/paste-files/native-chat-paste-files'
import {
  assertTrustedClipboardSender,
  assertTrustedClipboardTextSender,
  isTrustedClipboardRenderer
} from '../clipboard-ipc-handlers'
import { readClipboardPasteContent } from './chat-clipboard-paste-content'
import { buildClipboardImageThumbnail } from './clipboard-image-thumbnail'

const CHANNELS = [
  'clipboard:hasImage',
  'clipboard:readImageThumbnail',
  'clipboard:savePastedTextAsFile',
  'clipboard:restoreNativeChatPastes',
  'clipboard:readPasteContent'
] as const

/** Saves a long chat paste in Orca's paste folder, where draft restore counts it as kept. */
export async function saveChatPastedTextAsFile(args: unknown): Promise<string> {
  const request = (args ?? {}) as { text?: unknown; runtimeEnvironmentId?: unknown }
  if (typeof request.text !== 'string') {
    throw new Error('Pasted text is missing.')
  }
  assertClipboardTextWithinLimit(request.text)
  // Why: structured chats here run only on this machine; a paired server's chat stores its own pastes.
  if (typeof request.runtimeEnvironmentId === 'string' && request.runtimeEnvironmentId.trim()) {
    throw new Error('Pasted text files for a paired server are not available in this build.')
  }
  const folder = nativeChatPasteFolder()
  await mkdir(folder, { recursive: true })
  const filePath = path.join(folder, agentSessionPastedTextName(Date.now(), randomUUID()))
  await writeFile(filePath, request.text, { encoding: 'utf8', mode: 0o600 })
  return filePath
}

export function registerChatPasteHandlers(): void {
  for (const channel of CHANNELS) {
    ipcMain.removeHandler(channel)
  }
  ipcMain.handle(
    'clipboard:readPasteContent',
    (event, options?: ReadClipboardPasteContentOptions) => {
      assertTrustedClipboardTextSender(event)
      // Why: a dashboard popout pastes text only; files, HTML and images stay with the main window.
      return readClipboardPasteContent(options, !isTrustedClipboardRenderer(event.sender))
    }
  )
  ipcMain.handle('clipboard:hasImage', (event) => {
    assertTrustedClipboardSender(event)
    return (
      !clipboard.readImage().isEmpty() || clipboardFormatsIncludeImage(clipboard.availableFormats())
    )
  })
  ipcMain.handle('clipboard:readImageThumbnail', (event) => {
    assertTrustedClipboardSender(event)
    try {
      return buildClipboardImageThumbnail(clipboard.readImage())
    } catch {
      // The save call reports unreadable images; the preview is best effort.
      return null
    }
  })
  ipcMain.handle('clipboard:savePastedTextAsFile', (event, args: unknown) => {
    assertTrustedClipboardSender(event)
    return saveChatPastedTextAsFile(args)
  })
  ipcMain.handle('clipboard:restoreNativeChatPastes', (event, paths: unknown) => {
    assertTrustedClipboardSender(event)
    return restoreNativeChatPastes(paths)
  })
}
