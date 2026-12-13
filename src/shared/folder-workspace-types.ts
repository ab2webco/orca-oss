export type { FolderWorkspace } from './folder-workspaces/folder-workspace-types'
import type { WorkspaceLinkedItem } from './worktree/types'

export type WorkspaceScope =
  | { type: 'worktree'; worktreeId: string }
  | { type: 'folder'; folderWorkspaceId: string }

export type WorkspaceKey = `worktree:${string}` | `folder:${string}`

export type FolderWorkspaceLinkedTask = WorkspaceLinkedItem
