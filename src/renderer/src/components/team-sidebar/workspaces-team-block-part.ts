import type { TeamProjectLead } from './team-project-lead'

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
}): WorkspacesTeamBlockPart {
  const { crowned, projectLead, leadHostId } = args
  if (crowned || (projectLead.kind === 'lead' && projectLead.lead.hostId === leadHostId)) {
    return 'team'
  }
  return projectLead.kind === 'checking' ? 'checking' : 'none'
}
