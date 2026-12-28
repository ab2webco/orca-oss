import { teamLeadStateText } from '@/components/team-panel/team-agent-status'
import { translate } from '@/i18n/i18n'
import type { AgentStatusState } from '../../../../shared/agent-status-types'
import type {
  TeamCondition,
  TeamMemberCard,
  TeamStatus
} from '../../../../shared/team-panel-model-types'
import type { TeamSidebarLeadRow, TeamSidebarLeadTeam } from './team-sidebar-leads'
import {
  teamSidebarLeadMemberCounts,
  teamSidebarLeadTeamCountsOf
} from './team-sidebar-lead-member-card'
import type { TeamSidebarTeamChoices } from './team-sidebar-team-open-store'

/**
 * Whether a team shows its members: the person's choice for the first name that has one, so a lead's
 * own choice wins over one saved by project name, else open for the open project (ORCA-1783).
 */
export function teamSidebarTeamOpen(
  choices: TeamSidebarTeamChoices,
  names: readonly string[],
  openProject: boolean
): boolean {
  for (const name of names) {
    if (choices.closed.includes(name)) {
      return false
    }
    if (choices.open.includes(name)) {
      return true
    }
  }
  return openProject
}

/** The choices with one team opened or closed; every other team keeps its own choice. */
export function withTeamSidebarTeamOpen(
  choices: TeamSidebarTeamChoices,
  name: string,
  open: boolean
): TeamSidebarTeamChoices {
  const without = (names: readonly string[]): string[] => names.filter((one) => one !== name)
  return {
    open: open ? [name, ...without(choices.open)] : without(choices.open),
    closed: open ? without(choices.closed) : [name, ...without(choices.closed)]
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

/** Another lead's team as its row counts it, from the member cards it shows (ORCA-1783). */
export function teamSidebarLeadTeamShown(
  team: TeamSidebarLeadTeam | null,
  cards: readonly TeamMemberCard[]
): TeamSidebarLeadTeam | null {
  // Why with a host count only: before it answers, nothing else stands for a restored prompt.
  const seen = team ? cards.filter((card) => !card.restoredPrompt) : cards
  return teamSidebarLeadTeamCountsOf(team, {
    members: seen.length,
    ...teamSidebarLeadMemberCounts(seen)
  })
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
