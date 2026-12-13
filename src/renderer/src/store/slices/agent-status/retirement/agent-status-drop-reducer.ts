// ORCA-1718 stand-in: upstream's drop-state type only; our agent-status slice does the tab-prefix drop itself.
import type { AppState } from '../../../types'

/** The slice of app state the tab-prefix drop reduces over — narrow so callers
 *  outside the store (the paired snapshot apply) can build the same patch. */
export type AgentStatusTabPrefixDropState = Pick<
  AppState,
  | 'acknowledgedAgentsByPaneKey'
  | 'activityClearedAtByPaneKey'
  | 'agentLaunchConfigByPaneKey'
  | 'agentConversationsByPaneKey'
  | 'agentStatusByPaneKey'
  | 'agentStatusEpoch'
  | 'migrationUnsupportedByPtyId'
  | 'recentlyClosedAgentStatusTabIds'
  | 'recentlyRetiredAgentStatusPaneKeys'
  | 'sortEpoch'
  | 'tabsByWorktree'
  | 'unifiedTabsByWorktree'
>
