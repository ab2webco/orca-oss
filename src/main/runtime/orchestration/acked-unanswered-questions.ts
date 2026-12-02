import type { UnansweredQuestion } from '../../../shared/orchestration-check-output'
import type { OrchestrationDb } from './db'
import type { DeliveryRow } from './types'

/**
 * The ack fields of a check result. Acking marks a question read but leaves its member blocked in
 * `ask`, so each question still waiting for a reply is named back to the lead (ORCA-1541).
 */
export function acknowledgedCheckFields(
  db: Pick<OrchestrationDb, 'getQuestion'>,
  acknowledged: { delivery: Pick<DeliveryRow, 'id' | 'message_ids'> } | undefined
): { acknowledged: string | null; unansweredQuestions?: UnansweredQuestion[] } {
  if (!acknowledged) {
    return { acknowledged: null }
  }
  const unansweredQuestions: UnansweredQuestion[] = []
  for (const id of JSON.parse(acknowledged.delivery.message_ids) as string[]) {
    const question = db.getQuestion(id)
    if (question?.status === 'pending') {
      unansweredQuestions.push({
        id,
        askerHandle: question.asker_handle,
        dispatchId: question.dispatch_id
      })
    }
  }
  return unansweredQuestions.length > 0
    ? { acknowledged: acknowledged.delivery.id, unansweredQuestions }
    : { acknowledged: acknowledged.delivery.id }
}
