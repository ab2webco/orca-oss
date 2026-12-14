import { useAppStore } from '@/store'
import { activateAndRevealWorktree } from '@/lib/worktree-activation'
import { teamSidebarFollowOf, type TeamSidebarSelection } from './team-sidebar-model'
import { useTeamSidebarStore } from './team-sidebar-store'

/** Selects a row and points the center and the right sidebar at it, as upstream's sidebar does. */
export function selectTeamSidebarRow(selection: TeamSidebarSelection): void {
  useTeamSidebarStore.getState().select(selection)
  const follow = teamSidebarFollowOf(selection)
  // Why known only: a remote member's worktree may not be loaded here, and activation would fail.
  const state = useAppStore.getState()
  // Why the active host: a paired host's team lives on its workspace, and activating without the host drops it back to local.
  const host = state.activeWorkspaceExecutionHostId
  if (follow.worktreeId && host && state.getKnownWorktreeById(follow.worktreeId, host)) {
    activateAndRevealWorktree(follow.worktreeId, { revealInSidebar: false, executionHostId: host })
  } else if (follow.worktreeId && state.getKnownWorktreeById(follow.worktreeId)) {
    activateAndRevealWorktree(follow.worktreeId, { revealInSidebar: false })
  }
  useTeamSidebarStore.getState().anchor(useAppStore.getState().activeWorktreeId)
  state.setRightSidebarTab(follow.rightTab)
  state.setRightSidebarOpen(true)
}
