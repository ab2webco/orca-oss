import { beforeEach, describe, expect, it, vi } from 'vitest'

const activate = vi.fn()
vi.mock('@/lib/worktree-activation', () => ({
  activateAndRevealWorktree: (...args: unknown[]) => activate(...args)
}))
const focusTab = vi.fn()
vi.mock('@/lib/activate-tab-and-focus-pane', () => ({
  activateTabAndFocusPane: (...args: unknown[]) => focusTab(...args)
}))

type FakeState = {
  activeWorktreeId: string | null
  activeWorkspaceExecutionHostId: string | null
  known: Record<string, string | null>
  tabsByWorktree: Record<string, { id: string }[]>
}
const fake: FakeState = {
  activeWorktreeId: null,
  activeWorkspaceExecutionHostId: null,
  known: {},
  tabsByWorktree: {}
}
vi.mock('@/store', () => ({
  useAppStore: {
    getState: () => ({
      activeWorktreeId: fake.activeWorktreeId,
      activeWorkspaceExecutionHostId: fake.activeWorkspaceExecutionHostId,
      tabsByWorktree: fake.tabsByWorktree,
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
    focusTab.mockReset()
    fake.known = {}
    fake.tabsByWorktree = {}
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

  it("shows the lead's own tab, not the tab last active in its workspace", () => {
    const leaf = '0b8f6a52-7d1e-4c3a-9f4e-2a6b1c9d8e7f'
    fake.activeWorktreeId = 'wt-lead'
    fake.activeWorkspaceExecutionHostId = null
    fake.known = { 'wt-lead': null }
    fake.tabsByWorktree = { 'wt-lead': [{ id: 'tab-shell' }, { id: 'tab-lead' }] }

    selectTeamSidebarRow({ kind: 'lead', paneKey: `tab-lead:${leaf}`, worktreeId: 'wt-lead' })

    expect(focusTab).toHaveBeenCalledWith('tab-lead', leaf)
  })

  it('leaves the tabs alone for an agent whose pane has no tab in this window', () => {
    fake.activeWorktreeId = 'wt-lead'
    fake.known = { 'wt-lead': null }
    fake.tabsByWorktree = { 'wt-lead': [{ id: 'tab-shell' }] }

    selectTeamSidebarRow({
      kind: 'lead',
      paneKey: 'tab-elsewhere:0b8f6a52-7d1e-4c3a-9f4e-2a6b1c9d8e7f',
      worktreeId: 'wt-lead'
    })
    selectTeamSidebarRow({ kind: 'lead', paneKey: 'seed:1142', worktreeId: 'wt-lead' })

    expect(focusTab).not.toHaveBeenCalled()
  })
})
