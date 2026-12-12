import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestStore } from './store-test-helpers'

// ORCA-1148 (P3): the store keeps each pane's finished tools for the Activity detail's Historial.
describe('agent status tool steps', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps each finished tool, newest last, across the turn and the next', () => {
    vi.useFakeTimers()
    let now = new Date('2026-11-29T12:00:00.000Z').getTime()
    const store = createTestStore()
    const ping = (payload: Record<string, string>): void => {
      vi.setSystemTime((now += 1_000))
      store.getState().setAgentStatus('tab-1:1', { prompt: 'p1', ...payload } as never, 'claude')
    }

    ping({ state: 'working', toolName: 'Read', toolInput: 'merge-queue.md' })
    ping({ state: 'working', toolName: 'Read', toolInput: 'merge-queue.md' })
    ping({ state: 'working', toolName: 'Bash', toolInput: 'gh run list' })
    ping({ state: 'done' })

    const start = new Date('2026-11-29T12:00:00.000Z').getTime()
    // Each step is stamped when the next status showed it finished.
    expect(store.getState().agentStatusByPaneKey.get('tab-1:1')!.toolSteps).toEqual([
      { tool: 'Read', detail: 'merge-queue.md', at: start + 3_000 },
      { tool: 'Bash', detail: 'gh run list', at: start + 4_000 }
    ])
  })
})
