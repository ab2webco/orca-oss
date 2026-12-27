import { useAppStore } from '@/store'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import type {
  TeamLeadCard,
  TeamMemberCard,
  TeamPanelGameModel
} from '../../../../shared/team-panel-model-types'
import { useTeamSidebarAgent } from './use-team-sidebar-agent'
import type { TeamSidebarAgentSelection } from './team-sidebar-agent-view'

export type TeamSidebarAgentCard =
  | { state: 'none' }
  | { state: 'loading' }
  /** Its team cannot be read; retry is null when there is nothing to retry. */
  | { state: 'error'; agent: TeamSidebarAgentSelection; retry: (() => void) | null }
  | { state: 'gone'; agent: TeamSidebarAgentSelection }
  | {
      state: 'ready'
      agent: TeamSidebarAgentSelection
      team: TeamPanelGameModel
      card: { role: 'lead'; lead: TeamLeadCard } | { role: 'member'; member: TeamMemberCard }
      /** The project of the agent's worktree, else of its lead's, when this window knows it. */
      project: { repoId: string; name: string } | null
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
