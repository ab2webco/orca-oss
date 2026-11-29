/** How an owner question stops waiting without an answer (ORCA-1486). */
import {
  gameOwnerQuestionTickets,
  parseGameOwnerQuestion,
  type GameOwnerQuestion
} from './orchestrator-game-owner-questions'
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

/** A member the lead freed: its ticket and when, from the project's history. */
export type GameFreedTicket = { ticket: string | null; endedAt: string }

/**
 * Closes each open question whose every ticket had a member freed after it was asked; a question
 * with no ticket waits for an answer or a withdraw. `list` is null when none closed.
 */
export function closeGameOwnerQuestionsOfFreed<T>(
  list: readonly T[],
  freed: readonly GameFreedTicket[],
  at: string
): { list: (T | GameOwnerQuestion)[] | null; closed: GameOwnerQuestion[] } {
  const lastFreed = new Map<string, number>()
  for (const one of freed) {
    const endedAt = Date.parse(one.endedAt)
    const ticket = one.ticket?.toUpperCase()
    if (ticket && Number.isFinite(endedAt) && endedAt > (lastFreed.get(ticket) ?? -Infinity)) {
      lastFreed.set(ticket, endedAt)
    }
  }
  const closed: GameOwnerQuestion[] = []
  const next = list.map((one): T | GameOwnerQuestion => {
    const question = parseGameOwnerQuestion(one)
    const tickets = question ? gameOwnerQuestionTickets(question) : []
    const askedAt = question ? Date.parse(question.askedAt) : Number.NaN
    const allFreed =
      tickets.length > 0 &&
      tickets.every((ticket) => (lastFreed.get(ticket.toUpperCase()) ?? -Infinity) >= askedAt)
    if (!question || !gameOwnerQuestionIsOpen(question) || !allFreed) {
      return one
    }
    const shut: GameOwnerQuestion = {
      ...question,
      withdrawn: { at, by: 'freed', reason: null }
    }
    closed.push(shut)
    return shut
  })
  return { list: closed.length > 0 ? next : null, closed }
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
