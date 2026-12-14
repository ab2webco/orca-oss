// ORCA-1718 stand-in: upstream's right-sidebar state type only; our editor slice creates it, not upstream's creator.
import type {
  ActiveRightSidebarTab,
  ActivityBarPosition,
  RightSidebarExplorerView
} from '../../../../../shared/ui-chrome/ui-chrome-types'

export type RightSidebarState = {
  rightSidebarOpen: boolean
  /** In memory, set only on a bot page: the workspace choice its panel stands in for, which is what persists. */
  rightSidebarOpenBeforeBots: boolean | null
  rightSidebarWidth: number
  rightSidebarTab: ActiveRightSidebarTab
  rightSidebarExplorerView: RightSidebarExplorerView
  rightSidebarRouteRequestId: number
  /** Whether the latest route asked Agents to focus its search box (keyboard activation of its tab). */
  rightSidebarRouteFocusesVaultSearch: boolean
  /** Set to ask the Agent Session Search panel to widen to all computers and focus its box. */
  aiVaultSearchFocusRequested: boolean
  rightSidebarTabByWorktree: Record<string, ActiveRightSidebarTab>
  rightSidebarExplorerViewByWorktree: Record<string, RightSidebarExplorerView>
  /** In memory: the tab the mounted sidebar renders, which differs from rightSidebarTab when that tab is hidden here. */
  rightSidebarEffectiveTab: ActiveRightSidebarTab | null
  activityBarOrder: string[]
  /** Bot pages keep their own order, so their tabs never move workspace tabs. */
  activityBarBotOrder: string[]
  activityBarHidden: string[]
  setActivityBarOrder: (order: string[]) => void
  setActivityBarBotOrder: (order: string[]) => void
  setActivityBarHidden: (hidden: string[]) => void
  activityBarPosition: ActivityBarPosition
  toggleRightSidebar: () => void
  setRightSidebarOpen: (open: boolean) => void
  setRightSidebarWidth: (width: number) => void
  setRightSidebarTab: (tab: ActiveRightSidebarTab, options?: { focusVaultSearch?: boolean }) => void
  showRightSidebarFiles: () => void
  showRightSidebarSearch: (payload?: {
    query?: string | null
    includePattern?: string | null
  }) => void
  showAiVaultSearch: () => void
  clearAiVaultSearchFocusRequest: () => void
  setRightSidebarEffectiveTab: (tab: ActiveRightSidebarTab | null) => void
  setActivityBarPosition: (position: ActivityBarPosition) => void
}
