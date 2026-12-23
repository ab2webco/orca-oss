import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { useTeamPanelTarget } from '@/components/team-panel/use-team-panel-model'
import { useGameInboxAppState } from '@/components/game-inbox/game-inbox-app-state'
import type { GameOwnerQuestionHost } from '@/components/game-inbox/game-owner-questions-across-hosts'
import {
  environmentIdOfHost,
  otherGameOwnerQuestionGroups
} from '@/components/game-inbox/game-owner-question-groups'
import type { GameOwnerQuestion } from '../../../../shared/orchestrator-game-owner-questions'

/** The project whose own questions the sidebar already shows: its worktree and the host it runs on. */
export type TeamHomeProject = { worktreeId: string | null; environmentId: string | null }

const askedAt = (question: GameOwnerQuestion): number => Date.parse(question.askedAt) || 0

/** Every other project's open questions on every host, the one waiting longest first. */
export function otherProjectQuestionsOf(
  hosts: readonly GameOwnerQuestionHost[],
  home: TeamHomeProject
): GameOwnerQuestion[] {
  return otherGameOwnerQuestionGroups(hosts, home)
    .flatMap((group) => group.project.questions)
    .sort((a, b) => askedAt(a) - askedAt(b))
}

/**
 * Other projects' open questions. With a lead shown, "other" means other than the lead's project:
 * selecting a member on another host moves the active workspace, not the team the sidebar holds,
 * and counting from the active one counted the lead's questions twice.
 */
export function useOtherProjectQuestions(leadWorktreeId: string | null): GameOwnerQuestion[] {
  const target = useTeamPanelTarget()
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const activeHostId = useAppStore((s) => s.activeWorkspaceExecutionHostId)
  const hosts = useGameInboxAppState((s) => s.hosts)
  return useMemo(() => {
    const home: TeamHomeProject =
      leadWorktreeId && target
        ? {
            worktreeId: leadWorktreeId,
            environmentId: target.kind === 'environment' ? target.environmentId : null
          }
        : { worktreeId: activeWorktreeId ?? null, environmentId: environmentIdOfHost(activeHostId) }
    return otherProjectQuestionsOf(hosts, home)
  }, [hosts, leadWorktreeId, target, activeWorktreeId, activeHostId])
}
