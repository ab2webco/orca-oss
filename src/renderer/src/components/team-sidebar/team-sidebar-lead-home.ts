import { useAppStore } from '@/store'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { useTeamSidebarAgent } from './use-team-sidebar-agent'
import { useTeamInboxStore, type TeamInboxTab } from './team-inbox-store'

type LeadRef = { paneKey: string; worktreeId: string | null }

/** The lead's Home is on screen: the full question and the queue live there, so the left only points. */
export function useLeadHomeVisible(): boolean {
  const agent = useTeamSidebarAgent()
  const open = useAppStore((s) => s.rightSidebarOpen && s.rightSidebarTab === 'agent')
  return open && agent?.kind === 'lead'
}

/** The pane whose Home is on screen, or null: its row then leaves its actions to the Home's header. */
export function useAgentHomePaneKey(): string | null {
  const agent = useTeamSidebarAgent()
  const open = useAppStore((s) => s.rightSidebarOpen && s.rightSidebarTab === 'agent')
  return open && agent ? agent.paneKey : null
}

/** Bandeja is on screen: the full questions and messages live there, so every other place only points. */
export function useTeamInboxVisible(): boolean {
  const agent = useTeamSidebarAgent()
  const open = useAppStore((s) => s.rightSidebarOpen && s.rightSidebarTab === 'agent-inbox')
  return open && agent !== null
}

/** Opens the lead's Bandeja or PRs tab, the team's one home of its questions or its PRs (ORCA-1652). */
export function openLeadTab(lead: LeadRef, tab: 'agent-inbox' | 'agent-prs'): void {
  selectTeamSidebarRow({ kind: 'lead', paneKey: lead.paneKey, worktreeId: lead.worktreeId })
  useAppStore.getState().setRightSidebarTab(tab)
}

/** Opens Bandeja on one of its parts, and on a thread when one is named. */
export function openLeadInbox(
  lead: LeadRef,
  part: TeamInboxTab,
  thread: string | null = null
): void {
  useTeamInboxStore.getState().show(part, thread)
  openLeadTab(lead, 'agent-inbox')
}
