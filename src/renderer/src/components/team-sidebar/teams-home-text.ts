import { translate } from '@/i18n/i18n'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'

/** `3 members, 2 working, 1 waiting`, from what the lead's host counts. */
export function teamsHomeTeamLine(lead: TeamSidebarLeadRow): string | null {
  if (!lead.team) {
    return null
  }
  const parts = [
    lead.team.members === 1
      ? translate('teamsHome.counts.memberOne', '1 member')
      : translate('teamsHome.counts.members', '{{count}} members', { count: lead.team.members })
  ]
  if (lead.team.working > 0) {
    parts.push(
      translate('teamsHome.counts.working', '{{count}} working', { count: lead.team.working })
    )
  }
  if (lead.team.waiting > 0) {
    parts.push(
      translate('teamsHome.team.waiting', '{{count}} waiting', { count: lead.team.waiting })
    )
  }
  return parts.join(', ')
}
