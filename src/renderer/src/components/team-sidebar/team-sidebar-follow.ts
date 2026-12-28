import { toWebTerminalSurfaceTabId } from '../../../../shared/workspace-layout/terminal-surface-id'
import { useAppStore } from '@/store'
import { activateAndRevealWorktree } from '@/lib/worktree-activation'
import { activateTabAndFocusPane } from '@/lib/activate-tab-and-focus-pane'
import { parsePaneKey } from '../../../../shared/stable-pane-id'
import { teamSidebarFollowOf, type TeamSidebarSelection } from './team-sidebar-model'
import { useTeamSidebarStore } from './team-sidebar-store'

/**
 * Selects a row and points the center's workspace and the right sidebar at it, as upstream's sidebar
 * does. showTab: a direct click on a lead's row, the one selection that also brings its tab forward;
 * a member row or Back never does, so it never hides a terminal the person just opened (ORCA-1652).
 */
export function selectTeamSidebarRow(
  selection: TeamSidebarSelection,
  options: { showTab?: boolean } = {}
): void {
  useTeamSidebarStore.getState().select(selection)
  const follow = teamSidebarFollowOf(selection)
  // Why known only: a remote member's worktree may not be loaded here, and activation would fail.
  const state = useAppStore.getState()
  // Why the active host: a paired host's team lives on its workspace, and activating without the host drops it back to local.
  const host = state.activeWorkspaceExecutionHostId
  // Why its own host only: opened as local, a paired host's member worktree moves the Team panel off its lead's team (ORCA-1759).
  // Why a lead's too: a second lead on a paired host opened nothing, so the Home kept the first lead's team (ORCA-1783).
  const agentHost = selection.kind === 'project' ? undefined : selection.executionHostId
  if (agentHost) {
    if (follow.worktreeId && state.getKnownWorktreeById(follow.worktreeId, agentHost)) {
      activateAndRevealWorktree(follow.worktreeId, {
        revealInSidebar: false,
        executionHostId: agentHost
      })
    }
  } else if (follow.worktreeId && host && state.getKnownWorktreeById(follow.worktreeId, host)) {
    activateAndRevealWorktree(follow.worktreeId, { revealInSidebar: false, executionHostId: host })
  } else if (follow.worktreeId && state.getKnownWorktreeById(follow.worktreeId)) {
    activateAndRevealWorktree(follow.worktreeId, { revealInSidebar: false })
  }
  if (options.showTab && selection.kind === 'lead') {
    focusAgentTab(selection.paneKey)
  }
  useTeamSidebarStore.getState().anchor(useAppStore.getState().activeWorktreeId)
  state.setRightSidebarTab(follow.rightTab)
  state.setRightSidebarOpen(true)
}

/**
 * Shows the lead's own tab: activating its workspace alone left whichever tab was last active
 * there, such as an empty shell beside the lead (ORCA-1783). A pane with no tab here is left alone.
 */
function focusAgentTab(paneKey: string | null): void {
  const parsed = paneKey ? parsePaneKey(paneKey) : null
  if (!parsed) {
    return
  }
  const { activeWorktreeId, tabsByWorktree } = useAppStore.getState()
  const tabs = activeWorktreeId ? (tabsByWorktree[activeWorktreeId] ?? []) : []
  // Why the surface id too: a paired host's lead lives here in a web terminal surface tab.
  const tabId = [parsed.tabId, toWebTerminalSurfaceTabId(parsed.tabId)].find((id) =>
    tabs.some((tab) => tab.id === id)
  )
  if (tabId) {
    activateTabAndFocusPane(tabId, parsed.leafId)
  }
}
