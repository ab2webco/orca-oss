import { ipcMain } from 'electron'
import { plainTextContextMenuTargetChannel } from '../../shared/rich-markdown-context-menu'

/** A contenteditable that is not a markdown editor (the chat composer) marks itself before its
 *  context menu, so the menu offers plain edit items instead of markdown formatting. */
export function trackPlainTextContextMenuTarget(renderer: { id: number }): {
  take: () => boolean
  reset: () => void
  dispose: () => void
} {
  let pending = false
  const onTarget = (event: Electron.IpcMainEvent): void => {
    if (event.sender.id === renderer.id) {
      pending = true
    }
  }
  ipcMain.on(plainTextContextMenuTargetChannel, onTarget)
  return {
    take: () => {
      const marked = pending
      pending = false
      return marked
    },
    reset: () => {
      pending = false
    },
    dispose: () => {
      ipcMain.removeListener(plainTextContextMenuTargetChannel, onTarget)
    }
  }
}
