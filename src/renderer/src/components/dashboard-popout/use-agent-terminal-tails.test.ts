// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import type { AgentTerminalTailPtyReading } from '../../../../shared/agent-terminal-tail'
import { useAgentTerminalTails } from './use-agent-terminal-tails'

function answering(ids: string[]): Promise<AgentTerminalTailPtyReading[]> {
  return Promise.resolve(
    ids.map((ptyId) => ({ ptyId, tail: { read: true as const, lines: [`tail of ${ptyId}`] } }))
  )
}

describe('useAgentTerminalTails', () => {
  it('keeps a hidden pty’s tail while its agent is in the grid, and drops it once it leaves', async () => {
    const readPtys = vi.fn(answering)
    const { result, rerender } = renderHook(
      ({ ptyIds, keepPtyIds }: { ptyIds: string[]; keepPtyIds: string[] }) =>
        useAgentTerminalTails(ptyIds, { readPtys, intervalMs: 1_000_000, lines: 8, keepPtyIds }),
      { initialProps: { ptyIds: ['a', 'b'], keepPtyIds: ['a', 'b'] } }
    )
    await waitFor(() => expect(result.current.has('b')).toBe(true))

    rerender({ ptyIds: ['a'], keepPtyIds: ['a', 'b'] })
    await waitFor(() => expect(readPtys).toHaveBeenLastCalledWith(['a'], 8))
    await waitFor(() => expect(result.current.get('a')).toBeDefined())
    expect(result.current.get('b')).toEqual({ read: true, lines: ['tail of b'] })

    rerender({ ptyIds: ['a'], keepPtyIds: ['a'] })
    await waitFor(() => expect(result.current.has('b')).toBe(false))
  })
})
