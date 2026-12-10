import { useAppStore } from '@/store'

/** Whether the tab shows its file as read from disk: no draft and no unsaved edits. */
export function isTabShowingDiskText(fileId: string): boolean {
  const state = useAppStore.getState()
  const file = state.openFiles.find((openFile) => openFile.id === fileId)
  return file !== undefined && state.editorDrafts[fileId] === undefined && !file.isDirty
}
