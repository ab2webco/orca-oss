import { randomUUID } from 'node:crypto'
import { mkdir, rm, rmdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { BrowserWindow, dialog, ipcMain } from 'electron'
import { sanitizeAgentSessionAttachmentName } from '../../../shared/agent-session/agent-session-attachments'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { AGENT_IMAGE_MAX_BYTES } from '../../../shared/clipboard/clipboard-image'
import { detectImageFileSignature } from '../../../shared/file-content/image-file-signature'
import type { ConvertedImageDestination } from '../../../shared/native-chat/input/composer/agent-inline-image-types'
import { nativeChatPasteFolder } from '../paste-files/native-chat-paste-files'

const DESTINATIONS: readonly ConvertedImageDestination[] = ['chat-store', 'paste-folder', 'temp']
const CHANNELS = ['shell:pickAttachments', 'fs:saveConvertedImage', 'fs:discardConvertedImages']

// Temp copies an upload or staging read once; only these may be discarded.
const temporaryCopies = new Set<string>()

function shellInertFileName(name: string): string {
  return sanitizeAgentSessionAttachmentName(name).replace(/[^\p{L}\p{M}\p{N} ._-]/gu, '_')
}

/**
 * Saves the JPEG the window converted from a HEIC/HEIF/TIFF attachment. A local chat here sends an
 * image by its path, so its copy joins the chat's pastes in Orca's paste folder, kept as they are.
 */
export async function saveConvertedAgentImage(
  args: { name: string; bytes: Uint8Array; destination: ConvertedImageDestination },
  folders: { paste: () => string; temp: () => string } = {
    paste: nativeChatPasteFolder,
    temp: () => getAppEnvironment().getPath('temp')
  }
): Promise<string> {
  if (
    !(args.bytes instanceof Uint8Array) ||
    args.bytes.byteLength > AGENT_IMAGE_MAX_BYTES ||
    detectImageFileSignature(args.bytes)?.mimeType !== 'image/jpeg' ||
    !DESTINATIONS.includes(args.destination)
  ) {
    throw new Error('Not a converted chat image')
  }
  const name = shellInertFileName(
    `${path.basename(String(args.name)).replace(/\.[^.]*$/, '') || 'image'}.jpg`
  )
  const temporary = args.destination === 'temp'
  const folder = path.join(
    temporary ? folders.temp() : folders.paste(),
    `orca-paste-${randomUUID()}`
  )
  const filePath = path.join(folder, name)
  // A photo can be private and temp can be shared with other accounts.
  await mkdir(folder, { recursive: true, mode: 0o700 })
  try {
    await writeFile(filePath, args.bytes, { mode: 0o600, flag: 'wx' })
  } catch (error) {
    await rm(folder, { recursive: true, force: true })
    throw error
  }
  if (temporary) {
    temporaryCopies.add(filePath)
  }
  return filePath
}

/** Removes only temp copies this process wrote, then their folder when nothing else landed there. */
export async function discardConvertedAgentImages(paths: unknown): Promise<void> {
  for (const filePath of Array.isArray(paths) ? paths : []) {
    if (typeof filePath === 'string' && temporaryCopies.delete(filePath)) {
      await rm(filePath, { force: true }).catch(() => {})
      await rmdir(path.dirname(filePath)).catch(() => {})
    }
  }
}

export function registerChatAttachmentHandlers(): void {
  for (const channel of CHANNELS) {
    ipcMain.removeHandler(channel)
  }
  ipcMain.handle('shell:pickAttachments', async (event): Promise<string[]> => {
    const window = BrowserWindow.fromWebContents(event.sender)
    const options: Electron.OpenDialogOptions = { properties: ['openFile', 'multiSelections'] }
    const result = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options)
    return result.canceled ? [] : result.filePaths
  })
  ipcMain.handle('fs:saveConvertedImage', (_event, args) => saveConvertedAgentImage(args))
  ipcMain.handle('fs:discardConvertedImages', (_event, paths: unknown) =>
    discardConvertedAgentImages(paths)
  )
}
