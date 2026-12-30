import { useReadHostName } from '@/components/team-panel/team-read-host-name'
import { useSidebarTeamRosterStore } from './sidebar-team-roster'

/** What a team row's `local` host reads as: named after the host its kept roster was read from. */
export function useSidebarTeamRosterHostName(): string {
  return useReadHostName(useSidebarTeamRosterStore((s) => s.target))
}
