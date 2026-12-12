// ORCA-1718 stand-in: upstream's remote-page lookup only; the mirror projection is not ported.
import type {
  BrowserPage,
  BrowserWorkspace
} from '../../../../../shared/browser/workspaces/browser-workspace-types'
import type { Tab } from '../../../../../shared/workspace-layout/tab-groups/tab-types'
import type { WebSessionTabsSyncState } from '../state'

export function findBrowserWorkspaceForRemotePage(
  state: WebSessionTabsSyncState,
  worktreeId: string,
  environmentId: string,
  remotePageId: string,
  preferredWorkspaceId?: string
): { workspace: BrowserWorkspace; page: BrowserPage; unifiedTab: Tab | null } | null {
  let match: { workspace: BrowserWorkspace; page: BrowserPage } | null = null
  for (const workspace of state.browserTabsByWorktree[worktreeId] ?? []) {
    for (const page of state.browserPagesByWorkspace[workspace.id] ?? []) {
      const handle = state.remoteBrowserPageHandlesByPageId[page.id]
      // A relaunch restores streamed pages without a handle; their saved server page id still names this row.
      // Our store's page type does not declare the saved id upstream pages carry.
      const saved = page as {
        browserRuntimeEnvironmentId?: string | null
        remoteBrowserPageId?: string | null
      }
      const identity = handle ?? {
        environmentId: saved.browserRuntimeEnvironmentId,
        remotePageId: saved.remoteBrowserPageId
      }
      if (identity.environmentId === environmentId && identity.remotePageId === remotePageId) {
        if (preferredWorkspaceId !== undefined && workspace.id === preferredWorkspaceId) {
          match = { workspace, page }
          break
        }
        match ??= { workspace, page }
      }
    }
    if (
      match &&
      preferredWorkspaceId !== undefined &&
      match.workspace.id === preferredWorkspaceId
    ) {
      break
    }
  }
  return match
    ? {
        ...match,
        unifiedTab:
          (state.unifiedTabsByWorktree[worktreeId] ?? []).find(
            (tab) => tab.contentType === 'browser' && tab.entityId === match.workspace.id
          ) ?? null
      }
    : null
}
