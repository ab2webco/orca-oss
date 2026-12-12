import { ipcRenderer } from 'electron'
import { plainTextContextMenuTargetChannel } from '../../shared/rich-markdown-context-menu'
import type { AppApi } from './app-api'
import type { LinkPreviewApi } from './link-preview/link-preview-api'
import type { SpeechApi } from './speech-api'
import type { UiWindowApi } from './ui-window-api'

function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, value: T): void => callback(value)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

/** The window and clipboard members upstream's copied chat composer reads. */
export const chatSurfaceUiBridge = {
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
