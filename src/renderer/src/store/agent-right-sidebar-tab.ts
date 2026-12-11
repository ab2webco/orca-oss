import type { ActiveRightSidebarTab, AgentRightSidebarTab } from '../../../shared/ui-chrome-types'

export function isAgentRightSidebarTab(tab: ActiveRightSidebarTab): tab is AgentRightSidebarTab {
  return (
    tab === 'agent' || tab === 'agent-connectors' || tab === 'agent-inbox' || tab === 'agent-prs'
  )
}

/** What a restart and a paired host see: the agent tabs follow a selection that is not saved, so Explorer. */
export function persistableRightSidebarTab(
  tab: ActiveRightSidebarTab
): Exclude<ActiveRightSidebarTab, AgentRightSidebarTab> {
  return isAgentRightSidebarTab(tab) ? 'explorer' : tab
}

/** Why: an agent tab follows this window's selection; a saved state coming back (its own echo or an older save) must not close it. */
export function hydratedRightSidebarTab(
  current: ActiveRightSidebarTab,
  saved: ActiveRightSidebarTab
): ActiveRightSidebarTab {
  return isAgentRightSidebarTab(current) ? current : saved
}
