import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { hostPaneKeyOf } from '@/components/team-panel/team-panel-lead-read'
import type { AppState } from '@/store/types'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import type {
  TeamLeadCard,
  TeamMemberCard,
  TeamPanelGameModel
} from '../../../../shared/team-panel-model-types'
import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../../../../shared/execution-host'
import { parsePaneKey } from '../../../../shared/stable-pane-id'
import {
  isWebTerminalSurfaceTabId,
  toWebTerminalPaneKey
} from '../../../../shared/terminal-surface-id'
import { teamSidebarLeadMemberCardOf } from './team-sidebar-lead-member-card'
import { useTeamSidebarAgent } from './use-team-sidebar-agent'
import { classifyPaneKeyLiveness } from '@/store/slices/agent-status/live-status/agent-status-capacity-eviction'
import type { TeamSidebarAgentSelection } from './team-sidebar-agent-view'

export type TeamSidebarAgentCard =
  | { state: 'none' }
  | { state: 'loading' }
  /** Its team cannot be read; retry is null when there is nothing to retry. */
  | { state: 'error'; agent: TeamSidebarAgentSelection; retry: (() => void) | null }
  | { state: 'gone'; agent: TeamSidebarAgentSelection }
  /** A live member of another team whose workspace this window does not hold, so its team is not read here. */
  | { state: 'elsewhere'; agent: TeamSidebarAgentSelection; name: string; hostId: ExecutionHostId }
  | {
      state: 'ready'
      agent: TeamSidebarAgentSelection
      team: TeamPanelGameModel
      card: { role: 'lead'; lead: TeamLeadCard } | { role: 'member'; member: TeamMemberCard }
      /** The project of the agent's worktree, else of its lead's, when this window knows it. */
      project: { repoId: string; name: string } | null
    }

/**
 * The name of a selected member that still runs but whose workspace this window does not hold: its
 * selection could not move there, so the team read here is another one and never lists it (ORCA-1783).
 */
function teamSidebarElsewhereNameOf(
  state: Pick<AppState, 'getKnownWorktreeById' | 'agentStatusByPaneKey'>,
  agent: TeamSidebarAgentSelection | null
): string | null {
  if (agent?.kind !== 'member' || !agent.worktreeId) {
    return null
  }
  if (state.getKnownWorktreeById(agent.worktreeId, agent.executionHostId)) {
    return null
  }
  const entry = state.agentStatusByPaneKey.get(agent.paneKey)
  return entry?.orchestration?.parentPaneKey
    ? teamSidebarLeadMemberCardOf(entry, agent.worktreeId, false).name
    : null
}

function isTeamLeadOf(team: TeamPanelGameModel | null, agent: TeamSidebarAgentSelection): boolean {
  if (team === null) {
    return false
  }
  // Why: a lead start picks its lead before the team is read, by worktree alone, with no pane key.
  if (!agent.paneKey) {
    return agent.worktreeId !== null && team.lead.worktreeId === agent.worktreeId
  }
  return hostPaneKeyOf(team.lead.paneKey) === hostPaneKeyOf(agent.paneKey)
}

/** A lead row's pane key as its host spells it, and as this window mirrors a paired host's pane. */
function leadPaneKeysHere(paneKey: string): string[] {
  const pane = parsePaneKey(paneKey)
  return pane && !isWebTerminalSurfaceTabId(pane.tabId)
    ? [paneKey, toWebTerminalPaneKey(pane.tabId, pane.leafId)]
    : [paneKey]
}

/**
 * Whether a team read for this held lead can still land: it was just started (no pane key yet), or its
 * pane still runs. An ended lead reads gone instead of "Reading the team…" for good (ORCA-1783).
 */
function leadReadCanLand(
  state: Pick<AppState, 'terminalLayoutsByTabId' | 'agentStatusByPaneKey'>,
  agent: TeamSidebarAgentSelection
): boolean {
  if (!agent.paneKey) {
    return true
  }
  const livenessOf = classifyPaneKeyLiveness(state.terminalLayoutsByTabId)
  // Why the mirrored key too: a live paired lead read gone while its own team was read (ORCA-1833).
  return leadPaneKeysHere(agent.paneKey).some((paneKey) => {
    const liveness = livenessOf(paneKey)
    return (
      liveness === 'live' || (liveness === 'unprovable' && state.agentStatusByPaneKey.has(paneKey))
    )
  })
}

/** The selected lead or member's live card from the team model, and the project it works in. */
export function useTeamSidebarAgentCard(): TeamSidebarAgentCard {
  const agent = useTeamSidebarAgent()
  const { section, retry } = useTeamPanelModel()
  const worktreeId =
    agent && section.kind === 'ready' && section.value.kind === 'team'
      ? agent.kind === 'lead'
        ? section.value.lead.worktreeId
        : // Why the lead's as fallback: a member on another host works on the lead's project too.
          (section.value.members.find((one) => one.paneKey === agent.paneKey)?.worktreeId ??
          section.value.lead.worktreeId)
      : null
  const repoId = useAppStore((s) =>
    worktreeId ? (s.getKnownWorktreeById(worktreeId)?.repoId ?? null) : null
  )
  const repoName = useAppStore((s) =>
    repoId ? (s.repos.find((one) => one.id === repoId)?.displayName ?? null) : null
  )
  const elsewhere = useAppStore((s) => teamSidebarElsewhereNameOf(s, agent))
  const leadHeldHere = useAppStore((s) =>
    agent?.kind === 'lead' && agent.worktreeId
      ? s.getKnownWorktreeById(agent.worktreeId, agent.executionHostId) !== undefined
      : false
  )
  const leadCanLand = useAppStore((s) =>
    agent?.kind === 'lead' ? leadReadCanLand(s, agent) : false
  )
  if (!agent) {
    return { state: 'none' }
  }
  // Why: a failed read is no reading; the Home said "Reading the team…" until the next good one.
  if (section.kind === 'error') {
    return { state: 'error', agent, retry }
  }
  if (section.kind !== 'ready') {
    return { state: 'loading' }
  }
  const team = section.value.kind === 'team' ? section.value : null
  // Why: with two leads, the team read here may be the other lead's; its card is never this one's (ORCA-1783).
  if (agent.kind === 'lead' && !isTeamLeadOf(team, agent)) {
    if (leadHeldHere) {
      return leadCanLand ? { state: 'loading' } : { state: 'gone', agent }
    }
    return {
      state: 'elsewhere',
      agent,
      name: agent.name ?? translate('teamPanel.lead.badge', 'Lead'),
      hostId: agent.executionHostId ?? LOCAL_EXECUTION_HOST_ID
    }
  }
  const member =
    agent.kind === 'member' ? team?.members.find((one) => one.paneKey === agent.paneKey) : null
  if (!member && elsewhere) {
    return {
      state: 'elsewhere',
      agent,
      name: elsewhere,
      hostId: (agent.kind === 'member' && agent.executionHostId) || LOCAL_EXECUTION_HOST_ID
    }
  }
  if (!team || (agent.kind === 'member' && !member)) {
    return { state: 'gone', agent }
  }
  return {
    state: 'ready',
    agent,
    team,
    card: member ? { role: 'member', member } : { role: 'lead', lead: team.lead },
    project: repoId && repoName ? { repoId, name: repoName } : null
  }
}
