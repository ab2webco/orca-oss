import { useMemo } from 'react'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { useSidebarTeamRosterStore } from './sidebar-team-roster'
import { useSidebarListedWorktreesStore } from './sidebar-listed-worktrees'

type NestingTeam = {
  lead: Pick<TeamPanelGameModel['lead'], 'worktreeId'>
  members: readonly { worktreeId: string | null }[]
}

/**
 * The list without the open team's member workspaces while its lead's card is listed: that card
 * nests every member, so a member's own card drew it twice (ORCA-1783, fase 6 §5). A member
 * whose lead is filtered out, or folded in a collapsed group, keeps its own card.
 * `drawn` is the list's last drawn cards; null before the list first draws.
 */
export function withoutNestedTeamMembers<W extends { id: string }>(
  worktrees: W[],
  team: NestingTeam | null,
  drawn: ReadonlyMap<string, unknown> | null
): W[] {
  const leadWorktreeId = team?.lead.worktreeId ?? null
  if (
    !team ||
    leadWorktreeId === null ||
    !worktrees.some((one) => one.id === leadWorktreeId) ||
    (drawn !== null && !drawn.has(leadWorktreeId))
  ) {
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
  const drawn = useSidebarListedWorktreesStore((s) => s.sources)
  return useMemo(() => withoutNestedTeamMembers(worktrees, team, drawn), [worktrees, team, drawn])
}
