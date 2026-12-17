import { useAppStore } from '@/store'
import { isAgentRightSidebarTab } from '@/store/agent-right-sidebar-tab'
import { useTeamSidebarView } from './team-sidebar-store'
import { useHasGameLeadHandle } from '@/components/team-panel/game-lead-handles'

/** The team model is read now: the one list's team, Machines or an agent's Home is on screen (ORCA-1652). */
export function useTeamModelShown(): boolean {
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const view = useTeamSidebarView()
  const hasLead = useHasGameLeadHandle()
  // Why the lead gate on the list: it holds a team only while one runs; Machines reads its hosts anyway.
  const leftTeam = sidebarOpen && (view === 'machines' || hasLead)
  const agentTab = useAppStore(
    (s) => s.rightSidebarOpen && isAgentRightSidebarTab(s.rightSidebarTab)
  )
  return leftTeam || agentTab
}
