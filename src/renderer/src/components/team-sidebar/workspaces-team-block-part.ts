import type { TeamProjectLead } from './team-project-lead'
import type { TeamLeadReadState } from './use-team-sidebar-leads'

/** Which top the one list draws for the open project: its team, a read in progress, or no lead. */
export type WorkspacesTeamBlockPart = 'team' | 'checking' | 'none'

/**
 * Why the registry beside the crowns: after a restart the crowns are read last, and until then the
 * no-lead form drew the lead's own pane as a solo agent (ORCA-1783).
 */
export function workspacesTeamBlockPart(args: {
  crowned: boolean
  projectLead: TeamProjectLead
  leadHostId: string | null
  /** The project's own registry's read; another host's slow read must not hide Start (review C1). */
  ownRead: TeamLeadReadState | null
}): WorkspacesTeamBlockPart {
  const { crowned, projectLead, leadHostId, ownRead } = args
  if (crowned || (projectLead.kind === 'lead' && projectLead.lead.hostId === leadHostId)) {
    return 'team'
  }
  return ownRead === 'pending' ? 'checking' : 'none'
}
