import type { FolderWorkspace } from '../../shared/types'

/** The folder workspace a `folderWorkspaces:get` request names, or null once it is gone. */
export function folderWorkspaceById(
  store: { getFolderWorkspaces: () => FolderWorkspace[] },
  rawArgs: unknown
): FolderWorkspace | null {
  const id = (rawArgs as { folderWorkspaceId?: unknown } | null)?.folderWorkspaceId
  if (typeof id !== 'string' || !id) {
    throw new Error('invalid_folder_workspace_get_args')
  }
  return store.getFolderWorkspaces().find((workspace) => workspace.id === id) ?? null
}
