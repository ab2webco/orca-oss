import { useAppStore } from '@/store'
import { useTeamSidebarStore } from './team-sidebar-store'
import { teamSidebarAgentOf, type TeamSidebarAgentSelection } from './team-sidebar-agent-view'

/** The lead or member the right sidebar is about, or null once the person has moved to another workspace. */
export function useTeamSidebarAgent(): TeamSidebarAgentSelection | null {
  const selection = useTeamSidebarStore((s) => s.selection)
  const anchor = useTeamSidebarStore((s) => s.anchorWorktreeId)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  return teamSidebarAgentOf(selection, anchor, activeWorktreeId)
}
