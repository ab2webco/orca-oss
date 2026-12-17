import { describe, expect, it, vi } from 'vitest'
import {
  closeFailedStartAgent,
  markClosedAgentEffect
} from './orchestration-failed-start-agent-close'

const AGENT = { kind: 'terminal', role: 'agent', id: 'term_a', action: 'created' }

function runtimeWith(close: () => Promise<unknown>) {
  return { closeTerminal: vi.fn(close) } as never as Parameters<typeof closeFailedStartAgent>[0] & {
    closeTerminal: ReturnType<typeof vi.fn>
  }
}

describe('closeFailedStartAgent (ORCA-1798)', () => {
  it.each(['agent_readiness', 'setup_wait'])(
    'closes the pane a start opened at %s',
    async (stage) => {
      const runtime = runtimeWith(async () => ({}))
      expect(await closeFailedStartAgent(runtime, [AGENT], stage)).toBe('term_a')
      expect(runtime.closeTerminal).toHaveBeenCalledWith('term_a')
    }
  )

  it.each(['terminal_create', 'setup_start', 'dispatch_input'])(
    'leaves the pane alone when the start failed at %s',
    async (stage) => {
      const runtime = runtimeWith(async () => ({}))
      expect(await closeFailedStartAgent(runtime, [AGENT], stage)).toBeNull()
      expect(runtime.closeTerminal).not.toHaveBeenCalled()
    }
  )

  it('never closes a terminal the caller passed in', async () => {
    const runtime = runtimeWith(async () => ({}))
    const external = { ...AGENT, action: 'external' }
    expect(await closeFailedStartAgent(runtime, [external], 'agent_readiness')).toBeNull()
    expect(runtime.closeTerminal).not.toHaveBeenCalled()
  })

  it('reports nothing closed when the close fails', async () => {
    const runtime = runtimeWith(async () => {
      throw new Error('gone')
    })
    expect(await closeFailedStartAgent(runtime, [AGENT], 'agent_readiness')).toBeNull()
  })

  it('marks only the closed pane in the receipt', () => {
    const other = { kind: 'worktree', id: 'term_a' }
    expect(markClosedAgentEffect([AGENT, other], 'term_a')).toEqual([
      { ...AGENT, action: 'closed_after_failed_start' },
      other
    ])
    expect(markClosedAgentEffect([AGENT], null)).toEqual([AGENT])
  })
})
