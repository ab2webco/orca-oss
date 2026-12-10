import { useAppStore } from '@/store'
import { isAgentRightSidebarTab } from '@/store/agent-right-sidebar-tab'
import { useTeamSidebarView } from './team-sidebar-store'

/** The team model is read now: the left Team view or an agent's Home is on screen (ORCA-1652). */
export function useTeamModelShown(): boolean {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const view = useTeamSidebarView()
  const leftTeam = sidebarOpen && view === 'team'
  const agentTab = useAppStore(
    (s) => s.rightSidebarOpen && isAgentRightSidebarTab(s.rightSidebarTab)
  )
  return leftTeam || agentTab
}
