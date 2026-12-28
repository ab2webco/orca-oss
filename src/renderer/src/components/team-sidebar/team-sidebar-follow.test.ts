import { toWebTerminalSurfaceTabId } from '../../../../shared/workspace-layout/terminal-surface-id'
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
const { backToLeadHome } = await import('./agent-home-nav')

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

  // ORCA-1783: the open project's lead runs here, its second lead on a paired host.
  it("opens a second lead's workspace on its own host, not the active one", () => {
    fake.activeWorktreeId = 'wt-local'
    fake.activeWorkspaceExecutionHostId = null
    fake.known = { 'wt-local': null, 'wt-m1': 'runtime:m1' }

    selectTeamSidebarRow({
      kind: 'lead',
      paneKey: 'pane-m1',
      worktreeId: 'wt-m1',
      executionHostId: 'runtime:m1'
    })

    expect(activate).toHaveBeenCalledWith('wt-m1', {
      revealInSidebar: false,
      executionHostId: 'runtime:m1'
    })
  })

  it('opens a local lead with no host', () => {
    fake.activeWorktreeId = 'wt-other'
    fake.activeWorkspaceExecutionHostId = null
    fake.known = { 'wt-local': null }

    selectTeamSidebarRow({ kind: 'lead', paneKey: 'pane-1', worktreeId: 'wt-local' })

    expect(activate).toHaveBeenCalledWith('wt-local', { revealInSidebar: false })
  })

  it("a click on the lead's row shows its own tab, not the tab last active in its workspace", () => {
    const leaf = '0b8f6a52-7d1e-4c3a-9f4e-2a6b1c9d8e7f'
    fake.activeWorktreeId = 'wt-lead'
    fake.activeWorkspaceExecutionHostId = null
    fake.known = { 'wt-lead': null }
    fake.tabsByWorktree = { 'wt-lead': [{ id: 'tab-shell' }, { id: 'tab-lead' }] }

    selectTeamSidebarRow(
      { kind: 'lead', paneKey: `tab-lead:${leaf}`, worktreeId: 'wt-lead' },
      { showTab: true }
    )

    expect(focusTab).toHaveBeenCalledWith('tab-lead', leaf)
  })

  it("a click on a paired host's lead brings forward its web terminal surface tab here", () => {
    const leaf = '0b8f6a52-7d1e-4c3a-9f4e-2a6b1c9d8e7f'
    const surface = toWebTerminalSurfaceTabId('host-tab')
    fake.activeWorktreeId = 'wt-lead'
    fake.activeWorkspaceExecutionHostId = null
    fake.known = { 'wt-lead': null }
    fake.tabsByWorktree = { 'wt-lead': [{ id: 'tab-shell' }, { id: surface }] }

    selectTeamSidebarRow(
      { kind: 'lead', paneKey: `host-tab:${leaf}`, worktreeId: 'wt-lead' },
      { showTab: true }
    )

    expect(focusTab).toHaveBeenCalledWith(surface, leaf)
  })

  it('a member row and Back to the lead leave the center tab as it is (ORCA-1652)', () => {
    const leaf = '0b8f6a52-7d1e-4c3a-9f4e-2a6b1c9d8e7f'
    fake.activeWorktreeId = 'wt-lead'
    fake.activeWorkspaceExecutionHostId = null
    fake.known = { 'wt-lead': null }
    fake.tabsByWorktree = { 'wt-lead': [{ id: 'tab-lead' }, { id: 'tab-member' }] }

    selectTeamSidebarRow({ kind: 'member', paneKey: `tab-member:${leaf}`, worktreeId: 'wt-lead' })
    backToLeadHome({ paneKey: `tab-lead:${leaf}`, worktreeId: 'wt-lead' })

    expect(activate).toHaveBeenCalled()
    expect(focusTab).not.toHaveBeenCalled()
  })

  it('leaves the tabs alone for an agent whose pane has no tab in this window', () => {
    fake.activeWorktreeId = 'wt-lead'
    fake.known = { 'wt-lead': null }
    fake.tabsByWorktree = { 'wt-lead': [{ id: 'tab-shell' }] }

    selectTeamSidebarRow(
      {
        kind: 'lead',
        paneKey: 'tab-elsewhere:0b8f6a52-7d1e-4c3a-9f4e-2a6b1c9d8e7f',
        worktreeId: 'wt-lead'
      },
      { showTab: true }
    )
    selectTeamSidebarRow(
      { kind: 'lead', paneKey: 'seed:1142', worktreeId: 'wt-lead' },
      { showTab: true }
    )

    expect(focusTab).not.toHaveBeenCalled()
  })
})
