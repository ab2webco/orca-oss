// ORCA-1718 stand-in: closes a browser tab the way our tab-group close command does.
import { useAppStore } from '@/store'
import { destroyWorkspaceWebviews } from '@/store/slices/browser-webview-cleanup'
import { getRuntimeEnvironmentIdForWorktree } from '@/lib/worktree-runtime-owner'
import { browserWorkspaceHasRemoteOwner } from '@/runtime/remote-browser-tab-ownership'
import { closeWebRuntimeSessionTab, isWebRuntimeSessionActive } from '@/runtime/web-runtime-session'

export type BrowserWorkspaceTabClosePlan = {
  hostEnvironmentIds: (string | null)[]
  closesLocally: boolean
  removesVisibleTab: boolean
  localCloseReason?: 'cleanup'
}

export function closeWorkspaceBrowserTab(
  worktreeId: string,
  workspaceId: string,
  tabId?: string
): BrowserWorkspaceTabClosePlan {
  const state = useAppStore.getState()
  const runtimeEnvironmentId = getRuntimeEnvironmentIdForWorktree(state, worktreeId)
  const hasLocalPages = (state.browserPagesByWorkspace[workspaceId] ?? []).length > 0
  // Why: host-close a remote-owned browser or a pageless host mirror (else un-closable).
  const closesOnHost =
    isWebRuntimeSessionActive(runtimeEnvironmentId) &&
    (browserWorkspaceHasRemoteOwner(state, workspaceId, runtimeEnvironmentId) || !hasLocalPages)
  const visibleTabId =
    tabId ??
    (state.unifiedTabsByWorktree[worktreeId] ?? []).find((tab) => tab.entityId === workspaceId)?.id
  if (closesOnHost && visibleTabId) {
    void closeWebRuntimeSessionTab({
      worktreeId,
      tabId: visibleTabId,
      environmentId: runtimeEnvironmentId,
      reason: 'user'
    })
  }
  destroyWorkspaceWebviews(state.browserPagesByWorkspace, workspaceId)
  state.closeBrowserTab(workspaceId)
  if (visibleTabId) {
    state.closeUnifiedTab(visibleTabId)
  }
  return {
    hostEnvironmentIds: closesOnHost ? [runtimeEnvironmentId] : [],
    closesLocally: true,
    removesVisibleTab: Boolean(visibleTabId)
  }
}
