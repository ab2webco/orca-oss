import { useMemo } from 'react'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { useSidebarTeamRosterStore } from './sidebar-team-roster'

type NestingTeam = {
  lead: Pick<TeamPanelGameModel['lead'], 'worktreeId'>
  members: readonly { worktreeId: string | null }[]
}

/**
 * The list without the open team's member workspaces while its lead's card is listed: that card
 * nests every member, so a member's own card drew it twice (ORCA-1783, fase 6 §5). A member
 * whose lead is filtered out keeps its own card.
 */
export function withoutNestedTeamMembers<W extends { id: string }>(
  worktrees: W[],
  team: NestingTeam | null
): W[] {
  const leadWorktreeId = team?.lead.worktreeId ?? null
  if (!team || leadWorktreeId === null || !worktrees.some((one) => one.id === leadWorktreeId)) {
    return worktrees
  }
  const nested = new Set(
    team.members
      .map((member) => member.worktreeId)
      .filter((id): id is string => id !== null && id !== leadWorktreeId)
  )
  return nested.size === 0 ? worktrees : worktrees.filter((one) => !nested.has(one.id))
}

export function useWithoutNestedTeamMembers<W extends { id: string }>(worktrees: W[]): W[] {
  const team = useSidebarTeamRosterStore((s) => s.team)
  return useMemo(() => withoutNestedTeamMembers(worktrees, team), [worktrees, team])
}
