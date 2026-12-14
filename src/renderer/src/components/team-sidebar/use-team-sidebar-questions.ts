import { useMemo } from 'react'
import type {
  GameOwnerQuestion,
  GameOwnerReply
} from '../../../../shared/orchestrator-game-owner-questions'
import type { GameInboxScope } from '@/components/game-inbox/game-owner-questions-client'
import { useGameOwnerQuestions } from '@/components/game-inbox/useGameOwnerQuestions'
import { useTeamPanelTarget } from '@/components/team-panel/use-team-panel-model'
import { teamSidebarOpenQuestions } from './team-sidebar-model'

/** The lead's open owner questions, the ones Needs you shows and the Team rail icon counts. */
export function useTeamSidebarQuestions(leadWorktreeId: string | null): {
  questions: GameOwnerQuestion[]
  answer: (id: string, reply: GameOwnerReply) => Promise<void>
} {
  // Why the panel's target: selecting a remote member moves the active host, not the lead's board.
  const target = useTeamPanelTarget()
  // Why the lead's worktree: the board is the lead's, and selecting a member moves the active worktree.
  const scope = useMemo<GameInboxScope | null>(
    () => (leadWorktreeId && target ? { target, worktreeId: leadWorktreeId } : null),
    [leadWorktreeId, target]
  )
  const read = useGameOwnerQuestions(scope)
  const questions = useMemo(() => teamSidebarOpenQuestions(read.questions), [read.questions])
  return { questions, answer: read.answer }
}
