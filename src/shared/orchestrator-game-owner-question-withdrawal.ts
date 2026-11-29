/** How an owner question stops waiting without an answer (ORCA-1486). */
import { parseGameOwnerQuestion, type GameOwnerQuestion } from './orchestrator-game-owner-questions'
import {
  gameOwnerQuestionIsOpen,
  type GameOwnerWithdrawal
} from './orchestrator-game-owner-withdrawal-record'

export type GameOwnerWithdrawResult<T> =
  | {
      kind: 'withdrawn'
      list: (T | GameOwnerQuestion)[]
      question: GameOwnerQuestion
    }
  | { kind: 'repeated'; question: GameOwnerQuestion }
  | { kind: 'answered'; question: GameOwnerQuestion }
  | { kind: 'not_found' }

export function withdrawGameOwnerQuestion<T>(
  list: readonly T[],
  id: string,
  withdrawal: GameOwnerWithdrawal
): GameOwnerWithdrawResult<T> {
  const index = list.findIndex((one) => parseGameOwnerQuestion(one)?.id === id)
  const question = index === -1 ? null : parseGameOwnerQuestion(list[index])
  if (!question) {
    return { kind: 'not_found' }
  }
  if (question.answer) {
    return { kind: 'answered', question }
  }
  if (question.withdrawn) {
    return { kind: 'repeated', question }
  }
  const withdrawn: GameOwnerQuestion = { ...question, withdrawn: withdrawal }
  const next: (T | GameOwnerQuestion)[] = [...list]
  next[index] = withdrawn
  return { kind: 'withdrawn', list: next, question: withdrawn }
}

/** What `game.ownerQuestions` lists; withdrawn ones only on request, since an older client reads them as open. */
export function listedGameOwnerQuestions(
  list: readonly unknown[],
  args: { all?: boolean; withdrawn?: boolean }
): GameOwnerQuestion[] {
  return list.flatMap((one) => {
    const question = parseGameOwnerQuestion(one)
    if (!question) {
      return []
    }
    const shown = gameOwnerQuestionIsOpen(question)
      ? true
      : args.all === true && (!question.withdrawn || args.withdrawn === true)
    return shown ? [question] : []
  })
}
