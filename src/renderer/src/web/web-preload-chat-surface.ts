import type { PreloadApi } from '../../../preload/api-types'

// The browser client's answers to the members upstream v1.4.304's copied chat reads (ORCA-1718):
// it holds no runtime of its own, so it reports no structured chats and no local paste folder.

function windowActive(): boolean {
  return document.visibilityState === 'visible' && document.hasFocus()
}

export const webChatSurfaceAppApi = {
  isInstalledBundleReplaced: async () => false,
  holdsStructuredAgentSessions: async () => false,
  onStructuredAgentSessionsHeldChanged: () => () => {}
} satisfies Pick<
  PreloadApi['app'],
  | 'isInstalledBundleReplaced'
  | 'holdsStructuredAgentSessions'
  | 'onStructuredAgentSessionsHeldChanged'
>

export const webChatSurfaceUiApi = {
  savePastedTextAsFile: () =>
    Promise.reject(new Error('Saving pasted text as a file is not available in the browser.')),
  // Null: the browser cannot read the clipboard without a paste event.
  clipboardHasImage: async () => null,
  restoreNativeChatPastes: async (paths) =>
    paths.map((path) => ({ path, kept: false, exists: false })),
  onAgentSessionUploadRemoved: () => () => {},
  readClipboardImageThumbnail: async () => null,
  markPlainTextContextMenuTarget: () => {},
  isWindowActive: async () => windowActive(),
  onWindowActiveChanged: (callback) => {
    const relay = (): void => callback(windowActive())
    window.addEventListener('focus', relay)
    window.addEventListener('blur', relay)
    document.addEventListener('visibilitychange', relay)
    return () => {
      window.removeEventListener('focus', relay)
      window.removeEventListener('blur', relay)
      document.removeEventListener('visibilitychange', relay)
    }
  }
} satisfies Pick<
  PreloadApi['ui'],
  | 'savePastedTextAsFile'
  | 'clipboardHasImage'
  | 'restoreNativeChatPastes'
  | 'onAgentSessionUploadRemoved'
  | 'readClipboardImageThumbnail'
  | 'markPlainTextContextMenuTarget'
  | 'isWindowActive'
  | 'onWindowActiveChanged'
>

export const webSkillDeletionApi = {
  deleteSupported: async () => false,
  previewDelete: () =>
    Promise.reject(new Error('Deleting a skill is not available in this build.')),
  delete: () => Promise.reject(new Error('Deleting a skill is not available in this build.'))
} satisfies Pick<PreloadApi['skills'], 'deleteSupported' | 'previewDelete' | 'delete'>
