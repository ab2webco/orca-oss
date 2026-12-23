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
  // Why its own host only: opened as local, a paired host's member worktree moves the Team panel off its lead's team (ORCA-1759).
  const memberHost = selection.kind === 'member' ? selection.executionHostId : undefined
  if (memberHost) {
    if (follow.worktreeId && state.getKnownWorktreeById(follow.worktreeId, memberHost)) {
      activateAndRevealWorktree(follow.worktreeId, {
        revealInSidebar: false,
        executionHostId: memberHost
      })
    }
  } else if (follow.worktreeId && host && state.getKnownWorktreeById(follow.worktreeId, host)) {
    activateAndRevealWorktree(follow.worktreeId, { revealInSidebar: false, executionHostId: host })
  } else if (follow.worktreeId && state.getKnownWorktreeById(follow.worktreeId)) {
    activateAndRevealWorktree(follow.worktreeId, { revealInSidebar: false })
  }
  useTeamSidebarStore.getState().anchor(useAppStore.getState().activeWorktreeId)
  state.setRightSidebarTab(follow.rightTab)
  state.setRightSidebarOpen(true)
}

/**
 * A team row whose card already activates its workspace: select it and open its Home, anchored to
 * that workspace, so the lead's row in the one list opens what the Team view's did (ORCA-1783).
 */
export function openTeamSidebarHome(selection: TeamSidebarSelection): void {
  const store = useTeamSidebarStore.getState()
  store.select(selection)
  const follow = teamSidebarFollowOf(selection)
  store.anchor(follow.worktreeId)
  const state = useAppStore.getState()
  state.setRightSidebarTab(follow.rightTab)
  state.setRightSidebarOpen(true)
}
