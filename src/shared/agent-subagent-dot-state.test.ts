import { describe, expect, it } from 'vitest'
import { subagentDotState } from './agent-subagent-dot-state'

describe('subagentDotState', () => {
  it('shows a child upstream marks unverifiable as quiet, and keeps every other state', () => {
    expect(subagentDotState('unverifiable')).toBe('idle')
    for (const state of ['working', 'blocked', 'waiting', 'idle'] as const) {
      expect(subagentDotState(state)).toBe(state)
    }
  })
})
