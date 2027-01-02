import { isClaudeTerminalBackgroundTaskStatus } from './claude-background-task-inventory'

const CLAUDE_TASK_STOP_TOOLS = new Set(['TaskStop', 'KillShell', 'KillBash'])

/** The task a lead's TaskStop (KillShell on older builds) ended; PostToolUse fires only when it succeeded. */
function readClaudeStoppedTaskId(
  eventName: unknown,
  hookPayload: Record<string, unknown>
): string | undefined {
  const toolName = hookPayload['tool_name']
  if (
    eventName !== 'PostToolUse' ||
    typeof toolName !== 'string' ||
    !CLAUDE_TASK_STOP_TOOLS.has(toolName)
  ) {
    return undefined
  }
  const input = hookPayload['tool_input']
  if (typeof input !== 'object' || input === null) {
    return undefined
  }
  const fields = input as Record<string, unknown>
  const taskId = fields['task_id'] ?? fields['shell_id']
  return typeof taskId === 'string' && taskId.trim().length > 0 ? taskId.trim() : undefined
}

/** Ids of `taskIds` a lead inventory still lists as running; the rest need no more tracking. */
export function retainListedRunningTaskIds(
  taskIds: ReadonlySet<string>,
  backgroundTasks: unknown[]
): Set<string> {
  const listed = new Set<string>()
  for (const item of backgroundTasks) {
    if (typeof item !== 'object' || item === null) {
      continue
    }
    const obj = item as Record<string, unknown>
    const id = typeof obj.id === 'string' ? obj.id.trim() : ''
    const status = typeof obj.status === 'string' ? obj.status.trim().toLowerCase() : ''
    if (taskIds.has(id) && !isClaudeTerminalBackgroundTaskStatus(status)) {
      listed.add(id)
    }
  }
  return listed
}

/**
 * Record the task ids a pane's agent stopped and return the ones Claude still lists. Why: Claude
 * can keep listing a stopped task as running, which would hold the pane `working` (ORCA-1839).
 */
export function trackClaudeStoppedTaskIds(
  taskIdsByPaneKey: Map<string, Set<string>>,
  paneKey: string,
  eventName: unknown,
  hookPayload: Record<string, unknown>,
  isLeadEvent: boolean
): ReadonlySet<string> | undefined {
  let taskIds = taskIdsByPaneKey.get(paneKey)
  const stoppedTaskId = isLeadEvent ? readClaudeStoppedTaskId(eventName, hookPayload) : undefined
  if (stoppedTaskId) {
    taskIds = new Set(taskIds)
    taskIds.add(stoppedTaskId)
  }
  const backgroundTasks = hookPayload['background_tasks']
  if (taskIds && isLeadEvent && Array.isArray(backgroundTasks)) {
    taskIds = retainListedRunningTaskIds(taskIds, backgroundTasks)
  }
  if (taskIds && taskIds.size > 0) {
    taskIdsByPaneKey.set(paneKey, taskIds)
    return taskIds
  }
  taskIdsByPaneKey.delete(paneKey)
  return undefined
}

/** Ids either set names; undefined when neither names any. */
export function unionOfTaskIds(
  a: ReadonlySet<string> | undefined,
  b: ReadonlySet<string> | undefined
): ReadonlySet<string> | undefined {
  if (!a || a.size === 0) {
    return b
  }
  if (!b || b.size === 0) {
    return a
  }
  return new Set([...a, ...b])
}
