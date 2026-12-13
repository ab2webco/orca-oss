import { ipcRenderer } from 'electron'
import { plainTextContextMenuTargetChannel } from '../../shared/rich-markdown-context-menu'
import type { AppApi } from './app-api'
import type { FilesystemApi } from './filesystem-api'
import type { LinkPreviewApi } from './link-preview/link-preview-api'
import type { ShellApi } from './shell-api'
import type { SpeechApi } from './speech-api'
import type { UiWindowApi } from './ui-window-api'
import type { WorktreeApi } from './worktree-api'

function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, value: T): void => callback(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

/** The window and clipboard members upstream's copied chat composer reads. */
export const chatSurfaceUiBridge = {
  readClipboardPasteContent: (options) => ipcRenderer.invoke('clipboard:readPasteContent', options),
  savePastedTextAsFile: (args) => ipcRenderer.invoke('clipboard:savePastedTextAsFile', args),
  clipboardHasImage: () => ipcRenderer.invoke('clipboard:hasImage'),
  restoreNativeChatPastes: (paths) =>
    ipcRenderer.invoke('clipboard:restoreNativeChatPastes', paths),
  onAgentSessionUploadRemoved: (callback) =>
    subscribe<string>('app:agentSessionUploadRemoved', callback),
  readClipboardImageThumbnail: () => ipcRenderer.invoke('clipboard:readImageThumbnail'),
  markPlainTextContextMenuTarget: () => {
    ipcRenderer.send(plainTextContextMenuTargetChannel)
  },
  isWindowActive: () => ipcRenderer.invoke('window:isActive'),
  onWindowActiveChanged: (callback) => subscribe<boolean>('window:active-changed', callback)
} satisfies Pick<
  UiWindowApi,
  | 'readClipboardPasteContent'
  | 'savePastedTextAsFile'
  | 'clipboardHasImage'
  | 'restoreNativeChatPastes'
  | 'onAgentSessionUploadRemoved'
  | 'readClipboardImageThumbnail'
  | 'markPlainTextContextMenuTarget'
  | 'isWindowActive'
  | 'onWindowActiveChanged'
>

export const chatSurfaceAppBridge = {
  isInstalledBundleReplaced: () => ipcRenderer.invoke('app:isInstalledBundleReplaced'),
  holdsStructuredAgentSessions: () => ipcRenderer.invoke('app:holdsStructuredAgentSessions'),
  onStructuredAgentSessionsHeldChanged: (callback) =>
    subscribe<unknown>('app:structuredAgentSessionsHeldChanged', (held) => callback(held === true))
} satisfies Pick<
  AppApi,
  | 'isInstalledBundleReplaced'
  | 'holdsStructuredAgentSessions'
  | 'onStructuredAgentSessionsHeldChanged'
>

export const chatSurfaceSpeechBridge = {
  cancelDictation: (sessionId) => ipcRenderer.invoke('speech:cancelDictation', sessionId)
} satisfies Pick<SpeechApi, 'cancelDictation'>

export const linkPreviewBridge = {
  get: (request) => ipcRenderer.invoke('linkPreview:get', request)
} satisfies LinkPreviewApi

/** The attachment members upstream's chat composer calls: a multi-file pick and converted images. */
export const chatSurfaceShellBridge = {
  pickAttachments: () => ipcRenderer.invoke('shell:pickAttachments')
} satisfies Pick<ShellApi, 'pickAttachments'>

export const chatSurfaceFsBridge = {
  readFileChunk: (args) => ipcRenderer.invoke('fs:readFileChunk', args),
  prepareDroppedPaths: (args) => ipcRenderer.invoke('fs:prepareDroppedPaths', args),
  saveConvertedImage: (args) => ipcRenderer.invoke('fs:saveConvertedImage', args),
  discardConvertedImages: (paths) => ipcRenderer.invoke('fs:discardConvertedImages', paths)
} satisfies Pick<
  FilesystemApi['fs'],
  'readFileChunk' | 'prepareDroppedPaths' | 'saveConvertedImage' | 'discardConvertedImages'
>

export const chatSurfaceWorktreesBridge = {
  retireStrandedSleepRecord: (args) =>
    ipcRenderer.invoke('worktrees:retireStrandedSleepRecord', args)
} satisfies Pick<WorktreeApi, 'retireStrandedSleepRecord'>
