import { useAppStore } from '@/store'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { useTeamSidebarAgent } from './use-team-sidebar-agent'
import { useTeamSidebarStore, type TeamSidebarHomeFocus } from './team-sidebar-store'

type LeadRef = { paneKey: string; worktreeId: string | null }

/** The lead's Home is on screen: the full question and the queue live there, so the left only points. */
export function useLeadHomeVisible(): boolean {
  const agent = useTeamSidebarAgent()
  const open = useAppStore((s) => s.rightSidebarOpen && s.rightSidebarTab === 'agent')
  return open && agent?.kind === 'lead'
}

/** Opens the lead's Home and brings one of its parts into view. */
export function openLeadHome(lead: LeadRef, target: TeamSidebarHomeFocus['target']): void {
  selectTeamSidebarRow({ kind: 'lead', paneKey: lead.paneKey, worktreeId: lead.worktreeId })
  useTeamSidebarStore.getState().focusHome(target)
}
