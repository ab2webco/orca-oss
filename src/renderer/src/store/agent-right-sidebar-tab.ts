import type { ActiveRightSidebarTab, AgentRightSidebarTab } from '../../../shared/ui-chrome-types'

export function isAgentRightSidebarTab(tab: ActiveRightSidebarTab): tab is AgentRightSidebarTab {
  return tab === 'agent' || tab === 'agent-connectors'
}

/** What a restart and a paired host see: the agent tabs persist as the Team panel they came from. */
export function persistableRightSidebarTab(
  tab: ActiveRightSidebarTab
): Exclude<ActiveRightSidebarTab, AgentRightSidebarTab> {
  return isAgentRightSidebarTab(tab) ? 'team' : tab
}

/** Why: an agent tab follows this window's selection; a saved state coming back (its own 'team' echo or an older save) must not close it. */
export function hydratedRightSidebarTab(
  current: ActiveRightSidebarTab,
  saved: ActiveRightSidebarTab
): ActiveRightSidebarTab {
  return isAgentRightSidebarTab(current) ? current : saved
}
