import type { FolderWorkspace as UpstreamFolderWorkspace } from './folder-workspaces/folder-workspace-types'
import type { TaskSourceContext } from './task-source-context'
import type { TuiAgent } from './tui-agent'
import type { WorkspaceLinkedItem } from './worktree/types'

export type WorkspaceScope =
  | { type: 'worktree'; worktreeId: string }
  | { type: 'folder'; folderWorkspaceId: string }

export type WorkspaceKey = `worktree:${string}` | `folder:${string}`

/** Upstream's folder workspace; only the task link and launched agent also carry ours (Plane, claude-zai).
 *  Hand it to upstream's copied code through toUpstreamFolderWorkspace(s). */
export type FolderWorkspace = Omit<
  UpstreamFolderWorkspace,
  'linkedTaskSourceContext' | 'createdWithAgent'
> & {
  linkedTaskSourceContext?: TaskSourceContext | null
  createdWithAgent?: TuiAgent
}

export type FolderWorkspaceLinkedTask = WorkspaceLinkedItem
