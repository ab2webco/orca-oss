import type { DispatchContextRow, TaskRow } from './orchestration/types'

type Reads = {
  getTask: (id: string) => TaskRow | undefined
  getDispatchContext: (taskId: string) => DispatchContextRow | undefined
}

const ENDED_DISPATCH: ReadonlySet<string> = new Set(['completed', 'failed', 'circuit_broken'])

/**
 * Whether nothing will run a saved member's task again by itself: the task is gone or completed,
 * or its newest dispatch ended (ORCA-1483). A task with no dispatch yet is a launch in flight.
 */
export function isGameMemberTaskEnded(db: Reads | null | undefined, taskId: string): boolean {
  if (!db) {
    return false
  }
  const task = db.getTask(taskId)
  if (!task || task.status === 'completed') {
    return true
  }
  const latest = db.getDispatchContext(taskId)
  return latest !== undefined && ENDED_DISPATCH.has(latest.status)
}
