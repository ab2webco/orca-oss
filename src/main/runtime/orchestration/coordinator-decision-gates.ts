/** Decision-gate handling: opening a gate from a worker message and keeping gated tasks blocked. */
import type { OrchestrationDb } from './db'
import { parseObjectPayload } from './message-object-payload'
import type { MessageRow } from './types'

export function openDecisionGateFromMessage(
  db: OrchestrationDb,
  msg: MessageRow,
  onLog: (msg: string) => void
): void {
  onLog(`Decision gate from ${msg.from_handle}: ${msg.subject}`)

  const { taskId, dispatchId, question, options } = parseObjectPayload(msg)
  if (
    typeof taskId !== 'string' ||
    !taskId ||
    typeof question !== 'string' ||
    !question ||
    (dispatchId !== undefined && typeof dispatchId !== 'string')
  ) {
    onLog('Warning: decision_gate payload needs string taskId and question (and dispatchId if set)')
    return
  }
  if (!db.getTask(taskId)) {
    onLog(`Rejected decision gate from ${msg.from_handle}: Task ${taskId} does not exist`)
    return
  }

  db.createGate({
    taskId,
    question,
    options: gateOptionLabels(options, () =>
      onLog(
        `Warning: decision_gate from ${msg.from_handle} sent options that are not a string array; stored them as text labels`
      )
    )
  })

  onLog(`Task ${taskId} blocked on decision gate`)
}

// Options are display-only labels, so keep every worker-sent choice visible as text.
function gateOptionLabels(value: unknown, onCoerced: () => void): string[] | undefined {
  if (value === undefined || value === null || value === '') {
    return undefined
  }
  if (Array.isArray(value) && value.every((option) => typeof option === 'string')) {
    return value
  }
  onCoerced()
  return (Array.isArray(value) ? value : [value]).map((option: unknown) =>
    typeof option === 'string' ? option : JSON.stringify(option)
  )
}

export function reblockTasksWithPendingGates(db: OrchestrationDb): void {
  // Why: the coordinator never auto-resolves gates (humans do, via orchestration.gateResolve) — that would defeat them as approval checkpoints.
  const pendingGates = db.listGates({ status: 'pending' })
  for (const gate of pendingGates) {
    const task = db.getTask(gate.task_id)
    if (task && task.status !== 'blocked') {
      // Why: gate exists but task isn't blocked — re-block to restore the invariant.
      db.updateTaskStatus(gate.task_id, 'blocked')
    }
  }
}
