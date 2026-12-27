import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import type {
  TeamLeadCard,
  TeamMemberCard,
  TeamPanelGameModel
} from '../../../../shared/team-panel-model-types'
import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../../../../shared/execution-host'
import { teamSidebarLeadMemberCardOf } from './team-sidebar-lead-member-card'
import { useTeamSidebarAgent } from './use-team-sidebar-agent'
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
