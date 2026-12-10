import { useMemo } from 'react'
import type { GameInboxScope } from '@/components/game-inbox/game-owner-questions-client'
import { useTeamPanelTarget } from '@/components/team-panel/use-team-panel-model'

/** The lead's board: its questions and the members' mail, read where the lead runs. */
export function useLeadInboxScope(leadWorktreeId: string | null): GameInboxScope | null {
  // Why the panel's target: selecting a remote member moves the active host, not the lead's board.
  const target = useTeamPanelTarget()
  return useMemo<GameInboxScope | null>(
    () => (leadWorktreeId && target ? { target, worktreeId: leadWorktreeId } : null),
    [leadWorktreeId, target]
  )
}
