import type { AgentSessionAttachmentClipboardTarget } from '../../shared/agent-session/agent-session-attachments'
import type { ClipboardImageThumbnail } from '../../shared/clipboard/clipboard-image'
import type {
  ClipboardPasteContent,
  ReadClipboardPasteContentOptions
} from '../../shared/clipboard/clipboard-paste-content'
import type { ReadClipboardTextOptions } from '../../shared/clipboard-text'
import type { NativeFileDropPayload } from '../../shared/native-file-drop'
import type {
  RichMarkdownContextMenuCommandPayload,
  RichMarkdownContextMenuTableTarget
} from '../../shared/rich-markdown-context-menu'

export type UiWindowApi = {
  readClipboardText: (options?: ReadClipboardTextOptions) => Promise<string>
  /** One clipboard read for a whole paste: text, copied files, link HTML and image presence. */
  readClipboardPasteContent: (
    options?: ReadClipboardPasteContentOptions
  ) => Promise<ClipboardPasteContent>
  readSelectionClipboardText: (options?: ReadClipboardTextOptions) => Promise<string>
  saveClipboardImageAsTempFile: (args?: {
    connectionId?: string | null
    runtimeEnvironmentId?: string | null
    agentSessionAttachment?: AgentSessionAttachmentClipboardTarget
    /** A native-chat composer paste, kept where its draft can bring it back. */
    forNativeChatDraft?: boolean
    /** With `forNativeChatDraft`: a structured chat on this machine, whose sends claim its pastes. */
    forStructuredChat?: boolean
    /** Web client only: the paste event's picture, since insecure origins have no async clipboard. */
    eventImage?: Blob
    /** A marked notes image to save in place of the clipboard's image. */
    png?: Uint8Array
    /** Desktop only: the paste event's PNG as bytes (IPC cannot clone a Blob), saved before any native clipboard read. */
    eventImageBytes?: Uint8Array
  }) => Promise<string | null>
  /** Saves paste text on the execution host so the agent can read it. */
  savePastedTextAsFile: (args: {
    text: string
    runtimeEnvironmentId?: string | null
    agentSessionAttachment?: AgentSessionAttachmentClipboardTarget
  }) => Promise<string>
  clipboardHasImage: () => Promise<boolean | null>
  /** Only files inside Orca's paste folder count as kept. */
  restoreNativeChatPastes: (
    paths: string[]
  ) => Promise<{ path: string; kept: boolean; exists: boolean }[]>
  /** A sweep tried to remove this chat-attachment upload folder; drafts naming it check again. */
  onAgentSessionUploadRemoved: (callback: (uploadDir: string) => void) => () => void
  readClipboardImageThumbnail: () => Promise<ClipboardImageThumbnail | null>
  writeClipboardText: (text: string) => Promise<void>
  writeTerminalClipboardText: (text: string) => Promise<void>
  writeSelectionClipboardText: (text: string) => Promise<void>
  writeClipboardImage: (dataUrl: string) => Promise<void>
  performNativePaste: (options?: { mode?: 'paste' | 'paste-and-match-style' }) => void
  /** True once the window ran the action; false for a closed window or an untrusted sender. */
  performNativeSelectionAction: (action: 'copy' | 'select-all') => Promise<boolean>
  writeClipboardFile: (
    args:
      | {
          filePath: string
          connectionId?: string | null
        }
      | string
  ) => Promise<{ ok: boolean; reason?: string }>
  onFileDrop: (callback: (data: NativeFileDropPayload) => void) => () => void
  getZoomLevel: () => number
  setZoomLevel: (level: number) => void
  syncTrafficLights: (zoomFactor: number) => void
  setMarkdownEditorFocused: (focused: boolean) => void
  setRichMarkdownContextMenuTarget: (target: RichMarkdownContextMenuTableTarget | null) => void
  markPlainTextContextMenuTarget: () => void
  setTerminalInputFocused: (focused: boolean) => void
  setFloatingFocus: (state: { panelFocused: boolean; terminalFocused: boolean }) => void
  setShortcutRecorderFocused: (focused: boolean) => void
  onRichMarkdownContextCommand: (
    callback: (payload: RichMarkdownContextMenuCommandPayload) => void
  ) => () => void
  onFullscreenChanged: (callback: (isFullScreen: boolean) => void) => () => void
  minimize: () => void
  maximize: () => void
  isMaximized: () => Promise<boolean>
  onMaximizeChanged: (callback: (isMaximized: boolean) => void) => () => void
  /** Focused, shown and not minimized, from the window itself. */
  isWindowActive: () => Promise<boolean>
  onWindowActiveChanged: (callback: (active: boolean) => void) => () => void
  requestClose: () => void
  popupMenu: () => void
  onWindowCloseRequested: (callback: (data: { isQuitting: boolean }) => void) => () => void
  confirmWindowClose: () => void
  notifyWindowRevealed: () => void
}
