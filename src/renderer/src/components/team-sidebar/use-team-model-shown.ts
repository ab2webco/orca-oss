import { useAppStore } from '@/store'
import { isAgentRightSidebarTab } from '@/store/agent-right-sidebar-tab'
import { useTeamSidebarView } from './team-sidebar-store'

/** The team model is read now: the left Team view or an agent's Home is on screen (ORCA-1652). */
export function useTeamModelShown(): boolean {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const view = useTeamSidebarView()
  // Why Machines too: its cards are the team model's hosts and members.
  const leftTeam = sidebarOpen && (view === 'team' || view === 'machines')
  const agentTab = useAppStore(
    (s) => s.rightSidebarOpen && isAgentRightSidebarTab(s.rightSidebarTab)
  )
  return leftTeam || agentTab
}
