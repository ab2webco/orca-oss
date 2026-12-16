import { beforeEach, describe, expect, it, vi } from 'vitest'

const activateAndRevealWorktree = vi.fn()
const activateTabAndFocusPane = vi.fn()
let tabsByWorktree: Record<string, { id: string }[]> = {}

vi.mock('@/store', () => ({
  useAppStore: {
    getState: () => ({ tabsByWorktree, agentStatusByPaneKey: new Map() })
  }
}))
vi.mock('@/lib/worktree-activation', () => ({
  activateAndRevealWorktree: (...args: unknown[]) => activateAndRevealWorktree(...args)
}))
vi.mock('@/lib/activate-tab-and-focus-pane', () => ({
  activateTabAndFocusPane: (...args: unknown[]) => activateTabAndFocusPane(...args)
}))
vi.mock('../terminal-pane/stale-agent-row', () => ({ dismissStaleAgentRowByKey: vi.fn() }))

const LEAF = '00000000-0000-4000-8000-000000000001'

describe('activateWorktreeAgentTab', () => {
  beforeEach(() => {
    activateAndRevealWorktree.mockClear()
    activateTabAndFocusPane.mockClear()
    tabsByWorktree = { w1: [{ id: 'tab-1' }] }
  })

  // Why (ORCA-1757): the Team sidebar opens another host's agent tab on that host, not this one's.
  it("activates the worktree on the row's host, then focuses the pane", async () => {
    const { activateWorktreeAgentTab } = await import('./worktree-agent-row-actions')

    activateWorktreeAgentTab('w1', 'tab-1', `tab-1:${LEAF}`, 'runtime:m1')

    expect(activateAndRevealWorktree).toHaveBeenCalledWith('w1', { executionHostId: 'runtime:m1' })
    expect(activateTabAndFocusPane).toHaveBeenCalledWith('tab-1', LEAF, expect.any(Object))
  })

  it('activates as before when no host is named', async () => {
    const { activateWorktreeAgentTab } = await import('./worktree-agent-row-actions')

    activateWorktreeAgentTab('w1', 'tab-1', `tab-1:${LEAF}`)

    // Why exactly one argument: callers and tests that match the local call keep matching it.
    expect(activateAndRevealWorktree).toHaveBeenCalledWith('w1')
  })
})
