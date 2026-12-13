/** Turns a worker escalation into a dispatch failure, honoring the circuit breaker. */
import type { OrchestrationDb } from './db'
import { parseObjectPayload } from './message-object-payload'
import type { MessageRow } from './types'

/** Returns the task id when the escalation broke the circuit (task is now failed), else null. */
export function applyEscalationToDispatch(
  db: OrchestrationDb,
  msg: MessageRow,
  onLog: (msg: string) => void
): string | null {
  // An escalation without a payload is valid: its subject is the whole report.
  const { taskId, dispatchId } = parseObjectPayload(msg, () =>
    onLog(`Warning: escalation from ${msg.from_handle} has a payload that is not a JSON object`)
  )
  if (taskId === undefined || taskId === '') {
    return null
  }
  if (typeof taskId !== 'string' || (dispatchId !== undefined && typeof dispatchId !== 'string')) {
    onLog(
      `Warning: escalation from ${msg.from_handle} needs a string taskId (and dispatchId if set); its Dispatch is left as is`
    )
    return null
  }

  const task = db.getTask(taskId)
  if (!task || task.status === 'completed' || task.status === 'failed') {
    return null
  }

  const dispatch = db.getDispatchContext(taskId)
  if (!dispatch) {
    return null
  }

  // Why: fail the dispatch to increment the circuit breaker; under threshold the task returns to 'pending' for re-dispatch next tick.
  const updated = db.failDispatch(dispatch.id, msg.subject)
  if (updated?.status === 'circuit_broken') {
    onLog(`Task ${taskId} circuit broken after repeated failures`)
    db.updateTaskStatus(taskId, 'failed', `Circuit broken: ${msg.subject}`)
    return taskId
  }
  onLog(`Task ${taskId} will be retried (failure ${updated?.failure_count ?? 0}/3)`)
  return null
}
