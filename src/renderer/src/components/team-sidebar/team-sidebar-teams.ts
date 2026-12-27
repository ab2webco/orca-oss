import { teamLeadStateText } from '@/components/team-panel/team-agent-status'
import { translate } from '@/i18n/i18n'
import type { AgentStatusState } from '../../../../shared/agent-status-types'
import type {
  TeamCondition,
  TeamMemberCard,
  TeamStatus
} from '../../../../shared/team-panel-model-types'
import type { TeamSidebarProjectPrefs } from '../../../../shared/team-sidebar-project-prefs'
import type { TeamSidebarLeadRow, TeamSidebarLeadTeam } from './team-sidebar-leads'
import { teamSidebarLeadMemberCounts } from './team-sidebar-lead-member-card'

// Why a cap: the names are saved in the UI state, which must not grow without bound.
const MAX_TEAMS = 200

/**
 * Whether a team shows its members: the person's choice, kept by project name, else open for the
 * open project and closed for the others (ORCA-1783).
 */
export function teamSidebarTeamOpen(
  prefs: Pick<TeamSidebarProjectPrefs, 'teamsOpen' | 'teamsClosed'>,
  name: string,
  openProject: boolean
): boolean {
  if (prefs.teamsClosed?.includes(name)) {
    return false
  }
  return openProject || prefs.teamsOpen?.includes(name) === true
}

/** The prefs with one team opened or closed; every other team keeps its own choice. */
export function withTeamSidebarTeamOpen(
  prefs: TeamSidebarProjectPrefs,
  name: string,
  open: boolean
): TeamSidebarProjectPrefs {
  const without = (names: readonly string[] | undefined): string[] =>
    (names ?? []).filter((one) => one !== name)
  const teamsOpen = open ? [name, ...without(prefs.teamsOpen)] : without(prefs.teamsOpen)
  const teamsClosed = open ? without(prefs.teamsClosed) : [name, ...without(prefs.teamsClosed)]
  return {
    ...prefs,
    teamsOpen: teamsOpen.slice(0, MAX_TEAMS),
    teamsClosed: teamsClosed.slice(0, MAX_TEAMS)
  }
}

const CONDITION_OF: Record<AgentStatusState, TeamCondition> = {
  working: 'working',
  blocked: 'waiting',
  waiting: 'waiting',
  done: 'idle'
}

/**
 * Another project's lead state, worded as the open lead's: its pane's state, and Waiting on N agents
 * while its turn has ended and members still work. Null when nothing was read.
 */
export function teamSidebarOtherLeadState(
  row: Pick<TeamSidebarLeadRow, 'unproven' | 'team'>,
  paneState: AgentStatusState | null,
  status: TeamStatus | null
): string | null {
  if (row.unproven) {
    return translate('teamSidebar.leads.unproven', 'Not shown running')
  }
  if (paneState === null || status === null) {
    return null
  }
  return teamLeadStateText({
    status,
    condition: CONDITION_OF[paneState],
    liveAction: null,
    // Why working alone: one waiting for the person is on the needs-you badge, not waited on (ORCA-1783).
    waitingOn: row.team?.working ?? 0
  })
}

/**
 * Another lead's team as its row counts it. The members shown here are read live, so with all of
 * them shown they alone give the counts; the host's read, up to 30 s old, only covers members this
 * window does not show. Neither number is raised to the other's, which kept a stale one (ORCA-1783).
 */
export function teamSidebarLeadTeamShown(
  team: TeamSidebarLeadTeam | null,
  cards: readonly TeamMemberCard[]
): TeamSidebarLeadTeam | null {
  if (cards.length === 0) {
    return team
  }
  const seen = teamSidebarLeadMemberCounts(cards)
  const unseen = Math.max(0, (team?.members ?? 0) - cards.length)
  const unseenWorking = Math.min(unseen, Math.max(0, (team?.working ?? 0) - seen.working))
  const unseenWaiting = Math.min(
    unseen - unseenWorking,
    Math.max(0, (team?.waiting ?? 0) - seen.waiting)
  )
  return {
    ...team,
    members: cards.length + unseen,
    working: seen.working + unseenWorking,
    waiting: seen.waiting + unseenWaiting
  }
}

export type TeamSidebarTeamCounts = { working: number; needsYou: number }

/** "3 working · 1 needs you", or null when neither, for the counts' tooltip and label. */
export function teamSidebarTeamCountsText(counts: TeamSidebarTeamCounts): string | null {
  const parts = [
    counts.working > 0
      ? translate('teamPanel.activity.countWorking', '{{count}} working', {
          count: counts.working
        })
      : null,
    counts.needsYou > 0
      ? translate('teamPanel.activity.countNeedsYou', '{{count}} needs you', {
          count: counts.needsYou
        })
      : null
  ].filter((part): part is string => part !== null)
  return parts.length > 0 ? parts.join(' · ') : null
}
