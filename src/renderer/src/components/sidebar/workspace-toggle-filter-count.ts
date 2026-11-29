import { DEFAULT_SHOW_SLEEPING_WORKSPACES } from '../../../../shared/constants'
import { isSleepingSweepExemptionNarrowingList, type SidebarFilterState } from './visible-worktrees'

export type WorkspaceToggleFilterState = Pick<
  SidebarFilterState,
  | 'showSleepingWorkspaces'
  | 'hideDefaultBranchWorkspace'
  | 'hideAutomationGeneratedWorkspaces'
  | 'hideCliCreatedWorkspaces'
  | 'hideDetachedHeadWorkspaces'
  | 'hideWorkspacesFromOtherDevices'
  | 'alwaysShowDefaultBranchWorkspace'
>

/** How many rows of the Filters section narrow the list now; the Filters header and the options badge both read it. */
export function countActiveWorkspaceToggleFilters(state: WorkspaceToggleFilterState): number {
  return [
    state.showSleepingWorkspaces !== DEFAULT_SHOW_SLEEPING_WORKSPACES,
    isSleepingSweepExemptionNarrowingList(
      state.showSleepingWorkspaces,
      state.alwaysShowDefaultBranchWorkspace
    ),
    state.hideDefaultBranchWorkspace,
    state.hideAutomationGeneratedWorkspaces,
    state.hideCliCreatedWorkspaces,
    state.hideDetachedHeadWorkspaces,
    state.hideWorkspacesFromOtherDevices
  ].filter(Boolean).length
}
