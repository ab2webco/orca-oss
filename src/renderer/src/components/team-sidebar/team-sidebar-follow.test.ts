import { beforeEach, describe, expect, it, vi } from 'vitest'

const activate = vi.fn()
vi.mock('@/lib/worktree-activation', () => ({
  activateAndRevealWorktree: (...args: unknown[]) => activate(...args)
}))

type FakeState = {
  activeWorktreeId: string | null
  activeWorkspaceExecutionHostId: string | null
  known: Record<string, string | null>
}
const fake: FakeState = { activeWorktreeId: null, activeWorkspaceExecutionHostId: null, known: {} }
vi.mock('@/store', () => ({
  useAppStore: {
    getState: () => ({
      activeWorktreeId: fake.activeWorktreeId,
      activeWorkspaceExecutionHostId: fake.activeWorkspaceExecutionHostId,
      getKnownWorktreeById: (id: string, host?: string) =>
        id in fake.known && (host === undefined || fake.known[id] === host) ? { id } : undefined,
      setRightSidebarTab: vi.fn(),
      setRightSidebarOpen: vi.fn()
    })
  }
}))

const { selectTeamSidebarRow } = await import('./team-sidebar-follow')

describe('selectTeamSidebarRow', () => {
  beforeEach(() => {
    activate.mockReset()
    fake.known = {}
  })

  it("keeps a paired host's workspace on its host when its lead is selected", () => {
    fake.activeWorktreeId = 'wt-remote'
    fake.activeWorkspaceExecutionHostId = 'runtime:env-1'
    fake.known = { 'wt-remote': 'runtime:env-1' }

    selectTeamSidebarRow({ kind: 'lead', paneKey: 'pane-1', worktreeId: 'wt-remote' })

    expect(activate).toHaveBeenCalledWith('wt-remote', {
      revealInSidebar: false,
      executionHostId: 'runtime:env-1'
    })
  })

  it('opens a local lead with no host', () => {
    fake.activeWorktreeId = 'wt-other'
    fake.activeWorkspaceExecutionHostId = null
    fake.known = { 'wt-local': null }

    selectTeamSidebarRow({ kind: 'lead', paneKey: 'pane-1', worktreeId: 'wt-local' })

    expect(activate).toHaveBeenCalledWith('wt-local', { revealInSidebar: false })
  })
})
