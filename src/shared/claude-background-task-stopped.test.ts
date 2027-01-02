import { describe, expect, it } from 'vitest'
import {
  createHookListenerState,
  normalizeHookPayload,
  type HookListenerState
} from './agent-hook-listener'
import { makePaneKey } from './stable-pane-id'

const PANE = makePaneKey('tab-1', '11111111-1111-4111-8111-111111111111')
const shell = (id: string) => ({ id, type: 'shell', status: 'running', command: `sleep ${id}` })

function claudeEvent(state: HookListenerState, payload: Record<string, unknown>) {
  return normalizeHookPayload(state, 'claude', { paneKey: PANE, payload }, 'production')?.payload
}

const taskStop = (taskId: string) => ({
  hook_event_name: 'PostToolUse',
  tool_name: 'TaskStop',
  tool_input: { task_id: taskId },
  tool_response: {
    message: `Successfully stopped task: ${taskId} (sleep ${taskId})`,
    task_id: taskId,
    task_type: 'local_bash'
  }
})

// Why: a task the agent stopped can still be listed running by Claude's next Stop (ORCA-1839).
describe('Claude background task stopped by TaskStop', () => {
  it('ends the turn once every listed task was stopped, even if Claude still lists them', () => {
    const state = createHookListenerState()
    claudeEvent(state, { hook_event_name: 'UserPromptSubmit', prompt: 'run two' })
    expect(
      claudeEvent(state, { hook_event_name: 'Stop', background_tasks: [shell('a'), shell('b')] })
    ).toMatchObject({ state: 'working', backgroundOnly: true })

    claudeEvent(state, { hook_event_name: 'UserPromptSubmit', prompt: 'stop them' })
    claudeEvent(state, taskStop('a'))
    claudeEvent(state, taskStop('b'))
    const stop = claudeEvent(state, {
      hook_event_name: 'Stop',
      background_tasks: [shell('a'), shell('b')]
    })

    expect(stop?.state).toBe('done')
    expect(stop?.backgroundOnly).toBeUndefined()
  })

  it('keeps the turn working while a task the agent did not stop still runs', () => {
    const state = createHookListenerState()
    claudeEvent(state, { hook_event_name: 'UserPromptSubmit', prompt: 'run two' })
    claudeEvent(state, taskStop('a'))
    const stop = claudeEvent(state, {
      hook_event_name: 'Stop',
      background_tasks: [shell('a'), shell('b')]
    })

    expect(stop).toMatchObject({ state: 'working', backgroundOnly: true })
  })

  it('does not count a failed TaskStop as the end of its task', () => {
    const state = createHookListenerState()
    claudeEvent(state, { hook_event_name: 'UserPromptSubmit', prompt: 'stop it' })
    claudeEvent(state, { ...taskStop('a'), hook_event_name: 'PostToolUseFailure' })
    const stop = claudeEvent(state, { hook_event_name: 'Stop', background_tasks: [shell('a')] })

    expect(stop).toMatchObject({ state: 'working', backgroundOnly: true })
  })

  it('forgets a stopped id once a new session starts in the pane', () => {
    const state = createHookListenerState()
    claudeEvent(state, taskStop('a'))
    claudeEvent(state, { hook_event_name: 'SessionStart', source: 'clear' })
    claudeEvent(state, { hook_event_name: 'UserPromptSubmit', prompt: 'again' })
    const stop = claudeEvent(state, { hook_event_name: 'Stop', background_tasks: [shell('a')] })

    expect(stop).toMatchObject({ state: 'working', backgroundOnly: true })
  })
})
