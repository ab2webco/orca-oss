import type { GameBoardCaller, GameBoardProject } from './orchestrator-game-board'
import type { GameHistoryStore } from './orchestrator-game-history-store'
import type { GameOwnerQuestion } from '../../shared/orchestrator-game-owner-questions'
import {
  closeGameOwnerQuestionsOfFreed,
  withdrawGameOwnerQuestion,
  type GameFreedTicket,
  type GameOwnerWithdrawResult
} from '../../shared/orchestrator-game-owner-question-withdrawal'

type CloserDeps = {
  store: Pick<GameHistoryStore, 'changeOwnerQuestions'>
  projectOf: (caller: GameBoardCaller) => Promise<GameBoardProject>
  ownerQuestionsChanged?: (projectKey: string) => void
  ownerQuestionSettled?: (projectKey: string, question: GameOwnerQuestion) => void
  now?: () => Date
}

/** Ends an owner question that no answer will settle: withdrawn by the lead, or its members freed (ORCA-1486). */
export class GameOwnerQuestionCloser {
  constructor(private readonly deps: () => CloserDeps) {}

  /** The same id again is a no-op; an answered question is refused, since its answer stands. */
  async withdraw(
    args: GameBoardCaller & { id: string; reason?: string }
  ): Promise<{ question: GameOwnerQuestion; repeated: boolean }> {
    const deps = this.deps()
    const project = await deps.projectOf(args)
    if (project.isMember) {
      throw new Error('Only the lead withdraws a question it asked the person.')
    }
    const withdrawal = {
      at: (deps.now?.() ?? new Date()).toISOString(),
      by: 'lead' as const,
      reason: args.reason?.trim() || null
    }
    const result = await deps.store.changeOwnerQuestions<GameOwnerWithdrawResult<unknown>>(
      project.key,
      (list) => {
        const outcome = withdrawGameOwnerQuestion(list, args.id, withdrawal)
        return {
          list: outcome.kind === 'withdrawn' ? outcome.list : null,
          result: outcome
        }
      }
    )
    switch (result.kind) {
      case 'not_found':
        throw new Error(`No question ${args.id} in this project.`)
      case 'answered':
        throw new Error(
          `Question ${args.id} is already answered: ${result.question.answer?.text}. Act on that answer, or ask again.`
        )
      case 'repeated':
        return { question: result.question, repeated: true }
      case 'withdrawn':
        this.announce(project.key, [result.question])
        return { question: result.question, repeated: false }
    }
  }

  /** Called once a freed member is in the project's history; returns the questions it closed. */
  async closeFreed(
    projectKey: string,
    freed: readonly GameFreedTicket[]
  ): Promise<GameOwnerQuestion[]> {
    const deps = this.deps()
    const at = (deps.now?.() ?? new Date()).toISOString()
    const closed = await deps.store.changeOwnerQuestions(projectKey, (list) => {
      const outcome = closeGameOwnerQuestionsOfFreed(list, freed, at)
      return { list: outcome.list, result: outcome.closed }
    })
    this.announce(projectKey, closed)
    return closed
  }

  /** Refreshes an open Inbox and pushes or dismisses each question's phone notification. */
  announce(projectKey: string, changed: readonly GameOwnerQuestion[]): void {
    if (changed.length === 0) {
      return
    }
    const deps = this.deps()
    deps.ownerQuestionsChanged?.(projectKey)
    for (const question of changed) {
      deps.ownerQuestionSettled?.(projectKey, question)
    }
  }
}
