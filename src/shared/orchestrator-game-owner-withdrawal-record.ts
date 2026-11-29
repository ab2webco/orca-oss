/** The withdrawal an owner question carries; no imports, so the question parser can read it (ORCA-1486). */
/** `lead`: `game withdraw-owner`; `freed`: the member of every ticket it names was freed after it was asked. */
export type GameOwnerWithdrawal = {
  at: string
  by: 'lead' | 'freed'
  reason: string | null
}

export const GAME_OWNER_WITHDRAW_REASON_MAX = 500

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Undefined when absent or unreadable, so the question stays open rather than vanish. */
export function withdrawalOf(value: unknown): GameOwnerWithdrawal | undefined {
  if (!isRecord(value) || typeof value.at !== 'string') {
    return undefined
  }
  if (value.by !== 'lead' && value.by !== 'freed') {
    return undefined
  }
  const reason = typeof value.reason === 'string' ? value.reason : null
  return { at: value.at, by: value.by, reason }
}

export const gameOwnerQuestionIsOpen = (question: {
  answer: unknown
  withdrawn?: GameOwnerWithdrawal
}): boolean => question.answer === null && !question.withdrawn

export function gameOwnerWithdrawnText(withdrawal: GameOwnerWithdrawal): string {
  if (withdrawal.by === 'freed') {
    return `closed ${withdrawal.at}: the member of each ticket it names was freed`
  }
  return `withdrawn by the lead ${withdrawal.at}${withdrawal.reason ? `: ${withdrawal.reason}` : ''}`
}
