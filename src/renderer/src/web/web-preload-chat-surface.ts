import type { PreloadApi } from '../../../preload/api-types'
import { assertClipboardTextWithinLimitWithYield } from '../../../shared/clipboard/clipboard-text'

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
  // Text only: a browser lists copied files and images only inside a paste event.
  readClipboardPasteContent: async (options) => ({
    text: await assertClipboardTextWithinLimitWithYield(
      await (navigator.clipboard?.readText?.() ?? ''),
      options
    ),
    filePaths: [],
    linkHtml: '',
    hasImage: null
  }),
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

// No local files here: a pick attaches nothing, and there is no path to convert.
export const webChatSurfaceShellApi = {
  pickAttachments: async () => []
} satisfies Pick<PreloadApi['shell'], 'pickAttachments'>

export const webChatSurfaceFsApi = {
  prepareDroppedPaths: () =>
    Promise.reject(new Error('Preparing dropped file paths is not supported in the web client')),
  saveConvertedImage: () =>
    Promise.reject(new Error('Converted images are not saved in the web client')),
  discardConvertedImages: async () => {}
} satisfies Pick<
  PreloadApi['fs'],
  'prepareDroppedPaths' | 'saveConvertedImage' | 'discardConvertedImages'
>

// The browser client keeps no workspace session; its host retires sleep records itself.
export const webChatSurfaceWorktreesApi = {
  retireStrandedSleepRecord: async () => {}
} satisfies Pick<PreloadApi['worktrees'], 'retireStrandedSleepRecord'>

export const webSkillDeletionApi = {
  deleteSupported: async () => false,
  previewDelete: () =>
    Promise.reject(new Error('Deleting a skill is not available in this build.')),
  delete: () => Promise.reject(new Error('Deleting a skill is not available in this build.'))
} satisfies Pick<PreloadApi['skills'], 'deleteSupported' | 'previewDelete' | 'delete'>
