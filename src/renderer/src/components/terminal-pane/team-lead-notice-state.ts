import type { AgentStatusEntry } from '../../../../shared/agent-status-types'
import type { TerminalTab } from '../../../../shared/terminal-tab-types'
import type { TeamSessionRef } from '../../../../shared/team-panel-model-types'
import type { NewTabTeamMenuState } from '../tab-bar/new-tab-team-menu-state'

/** What a plain Claude tab offers when its project already has a team (ORCA-717). */
export type TeamLeadNotice =
  | { kind: 'go-to-lead'; lead: TeamSessionRef }
  | { kind: 'reopen'; accountId: string | null }

// Why a prefix: a tab id has no colon, and an older host's numeric pane keys share it.
export const isPaneOfTab = (paneKey: string, tabId: string): boolean =>
  paneKey.startsWith(`${tabId}:`)

/** Null hides the notice: no team, a read still pending, or this tab is the lead's own. */
export function teamLeadNoticeOf(tabId: string, team: NewTabTeamMenuState): TeamLeadNotice | null {
  if (team.kind === 'lead-live') {
    return isPaneOfTab(team.lead.paneKey, tabId) ? null : { kind: 'go-to-lead', lead: team.lead }
  }
  return team.kind === 'lead-closed' ? { kind: 'reopen', accountId: team.accountId } : null
}

/**
 * A tab where the person started Claude themselves. Why not Agent Teams: the lead and its members
 * run there, and /orca-game:lead already answers in it. Why not a dispatched agent: the host counts
 * a pane with an orchestration parent as a member.
 */
export function isPlainClaudeTab(
  tab: Pick<TerminalTab, 'launchAgent'> | undefined,
  entries: readonly Pick<AgentStatusEntry, 'agentType' | 'orchestration'>[]
): boolean {
  if (!tab || tab.launchAgent === 'claude-agent-teams') {
    return false
  }
  return (
    entries.some((entry) => entry.agentType === 'claude') &&
    !entries.some((entry) => entry.orchestration)
  )
}
