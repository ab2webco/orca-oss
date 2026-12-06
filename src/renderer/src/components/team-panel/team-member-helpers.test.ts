import { describe, expect, it } from 'vitest'
import type { AgentSubagentSnapshot } from '../../../../shared/agent-status-types'
import { teamHelpersOf } from './team-member-helpers'

const helper = (over: Partial<AgentSubagentSnapshot>): AgentSubagentSnapshot => ({
  id: 'a1',
  state: 'working',
  startedAt: 1,
  ...over
})

describe('teamHelpersOf', () => {
  it('counts the helpers still working and keeps each one type, task, model, state and start', () => {
    const result = teamHelpersOf([
      helper({ id: 'a1', description: 'Map sidebar rows', agentType: 'Explore', model: 'haiku' }),
      helper({ id: 'a2', description: 'Inventory sidebar', state: 'waiting', startedAt: 5 }),
      helper({ id: 'a3', agentType: 'Explore', state: 'idle', startedAt: 0 })
    ])

    expect(result.running).toBe(1)
    expect(result.helpers).toEqual([
      {
        id: 'a1',
        agentType: 'Explore',
        task: 'Map sidebar rows',
        model: 'haiku',
        state: 'working',
        startedAt: 1
      },
      {
        id: 'a2',
        agentType: null,
        task: 'Inventory sidebar',
        model: null,
        state: 'waiting',
        startedAt: 5
      },
      // Why null: 0 is the wire's "never observed", which no age may read as 1970.
      { id: 'a3', agentType: 'Explore', task: null, model: null, state: 'idle', startedAt: null }
    ])
  })

  it('has nothing to show when the member runs no helpers', () => {
    expect(teamHelpersOf(undefined)).toEqual({ running: 0, helpers: [] })
    expect(teamHelpersOf([])).toEqual({ running: 0, helpers: [] })
  })
})
