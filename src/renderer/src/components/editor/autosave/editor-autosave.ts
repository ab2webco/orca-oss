// ORCA-1718 stand-in: our editor autosave lives in components/editor/editor-autosave.ts; this keeps upstream's close-request signature.
import {
  ORCA_EDITOR_FILE_SAVED_EVENT,
  ORCA_EDITOR_REQUEST_FILE_CLOSE_EVENT
} from '@/components/editor/editor-autosave'

export { ORCA_EDITOR_FILE_SAVED_EVENT, ORCA_EDITOR_REQUEST_FILE_CLOSE_EVENT }

export type EditorRequestFileCloseDetail = {
  fileId: string
  tabId?: string
  /** Runs once the file actually closes — after save or discard, never on cancel. */
  onClosed?: () => void
}

// Our Terminal.tsx listener reads only fileId; the extra fields ride along for when it learns them.
export function requestEditorFileClose(
  fileId: string,
  options?: Pick<EditorRequestFileCloseDetail, 'onClosed' | 'tabId'>
): void {
  window.dispatchEvent(
    new CustomEvent<EditorRequestFileCloseDetail>(ORCA_EDITOR_REQUEST_FILE_CLOSE_EVENT, {
      detail: { fileId, ...options }
    })
  )
}
