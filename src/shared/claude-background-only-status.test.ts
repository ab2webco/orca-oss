import { describe, expect, it } from 'vitest'
import { createHookListenerState, normalizeHookPayload } from './agent-hook-listener'
import { normalizeAgentStatusPayload } from './agent-status-types'
import { gameFleetRowOf } from './orchestrator-game-fleet-verbs'
import type { GameAgent } from './orchestrator-game-state'
import { makePaneKey } from './stable-pane-id'

const PANE = makePaneKey('tab-1', '11111111-1111-4111-8111-111111111111')
const RUNNING_SHELL = { id: 'shell-1', type: 'shell', status: 'running' }
const RUNNING_AGENT = { id: 'agent-1', type: 'subagent', status: 'running' }

function claudeEvents(payloads: Record<string, unknown>[]) {
  const state = createHookListenerState()
  return payloads.map(
    (payload) =>
      normalizeHookPayload(state, 'claude', { paneKey: PANE, payload }, 'production')?.payload
  )
}

describe('Claude backgroundOnly status (ORCA-1618)', () => {
  it('marks only the Stop that leaves a background shell running, until the next turn', () => {
    const [prompt, tool, stop, wake, finalStop] = claudeEvents([
      { hook_event_name: 'UserPromptSubmit', prompt: 'wait for CI' },
      { hook_event_name: 'PreToolUse', tool_name: 'Bash' },
      { hook_event_name: 'Stop', background_tasks: [RUNNING_SHELL] },
      { hook_event_name: 'UserPromptSubmit', prompt: 'continue' },
      { hook_event_name: 'Stop', background_tasks: [] }
    ])
    expect([prompt, tool, stop, wake, finalStop].map((one) => one?.state)).toEqual([
      'working',
      'working',
      'working',
      'working',
      'done'
    ])
    expect([prompt, tool, stop, wake, finalStop].map((one) => one?.backgroundOnly)).toEqual([
      undefined,
      undefined,
      true,
      undefined,
      undefined
    ])
  })

  it('does not mark a Stop whose background subagent still works', () => {
    const [, stop] = claudeEvents([
      { hook_event_name: 'UserPromptSubmit', prompt: 'delegate' },
      { hook_event_name: 'Stop', background_tasks: [RUNNING_SHELL, RUNNING_AGENT] }
    ])
    expect(stop).toMatchObject({ state: 'working' })
    expect(stop?.backgroundOnly).toBeUndefined()
  })

  it('drops the flag from any state but working', () => {
    expect(normalizeAgentStatusPayload({ state: 'done', backgroundOnly: true })).toMatchObject({
      backgroundOnly: undefined
    })
    expect(normalizeAgentStatusPayload({ state: 'working', backgroundOnly: true })).toMatchObject({
      backgroundOnly: true
    })
  })
})

const waiting = (overrides: Partial<GameAgent>): GameAgent => ({
  paneKey: 'p',
  displayName: 'ORCA-1618 wait',
  agentType: 'claude',
  state: 'working',
  toolName: 'Bash',
  isLeader: false,
  isMember: true,
  terminalHandle: 'term_1',
  backgroundWait: true,
  hookAt: Date.parse('2026-12-07T10:00:00.000Z'),
  ...overrides
})

describe('fleet row of a member on a background wait (ORCA-1618)', () => {
  it('keeps naming the wait once the silent hook reads unknown', () => {
    const row = gameFleetRowOf(
      waiting({}),
      undefined,
      undefined,
      Date.parse('2026-12-07T12:03:00Z')
    )
    expect(row.phase).toBe('unknown')
    expect(row.next).toBe(
      'at its prompt, waiting on its background task for 2h 3m: read its terminal (orca game member ORCA-1618) and nudge it if that wait is stuck'
    )
  })

  it('ignores a stale flag once the member is no longer working', () => {
    const row = gameFleetRowOf(waiting({ state: 'idle' }))
    expect(row.backgroundWaitSince).toBeNull()
    expect(row.next).not.toMatch(/background/)
  })
})
