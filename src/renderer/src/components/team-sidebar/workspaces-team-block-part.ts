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
  /** The registry that holds the open project's lead; null with no project open. */
  leadHostId: string | null
  /** The project's own registry's read; another host's slow read must not hide Start (review C1). */
  ownRead: TeamLeadReadState | null
  /** The restored session: before it, no project is known and no answer is a "no lead". */
  sessionReady: boolean
}): WorkspacesTeamBlockPart {
  const { crowned, projectLead, leadHostId, ownRead, sessionReady } = args
  if (crowned || (projectLead.kind === 'lead' && projectLead.lead.hostId === leadHostId)) {
    return 'team'
  }
  if (!sessionReady) {
    return 'checking'
  }
  // Why any unread state: a registry the poll has not listed yet has not said "no lead" either.
  return leadHostId !== null && ownRead !== 'ok' && ownRead !== 'failed' ? 'checking' : 'none'
}
