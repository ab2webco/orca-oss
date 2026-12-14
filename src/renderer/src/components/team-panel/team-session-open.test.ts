import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamSessionRef } from '../../../../shared/team-panel-model-types'

const calls = vi.hoisted(() => ({
  reveal: vi.fn(),
  focusPane: vi.fn(),
  rpc: vi.fn(),
  toastError: vi.fn(),
  setTabViewMode: vi.fn()
}))
let tabsByWorktree: Record<string, { id: string; launchAgent?: string }[]> = {}
let hostId: string | null = null
let defaultViewChat = false

vi.mock('@/store', () => ({
  useAppStore: {
    getState: () => ({
      tabsByWorktree,
      activeWorkspaceExecutionHostId: hostId,
      settings: { experimentalNativeChat: true, openAgentTabsInChatByDefault: defaultViewChat },
      unifiedTabsByWorktree: {
        'wt-7': [{ id: 'u-7', entityId: 'tab-7', contentType: 'terminal', worktreeId: 'wt-7' }]
      },
      agentStatusByPaneKey: new Map(),
      repos: [],
      worktreesByRepo: {},
      setTabViewMode: calls.setTabViewMode
    })
  }
}))
vi.mock('@/lib/worktree-activation', () => ({ activateAndRevealWorktree: calls.reveal }))
vi.mock('@/lib/activate-tab-and-focus-pane', () => ({ activateTabAndFocusPane: calls.focusPane }))
vi.mock('@/runtime/runtime-rpc-client', () => ({ callRuntimeRpc: calls.rpc }))
vi.mock('sonner', () => ({ toast: { error: calls.toastError } }))

const { openTeamSession } = await import('./team-session-open')

const LEAF = '7f3c1e2a-4b5d-4c6e-8f90-a1b2c3d4e5f6'

const local = (over: Partial<TeamSessionRef> = {}): TeamSessionRef => ({
  paneKey: `tab-7:${LEAF}`,
  terminalHandle: 'term-7',
  worktreeId: 'wt-7',
  host: { kind: 'local' },
  ...over
})

describe('openTeamSession', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    tabsByWorktree = { 'wt-7': [{ id: 'tab-7' }] }
    hostId = null
    defaultViewChat = false
  })

  it("opens a local member's own tab and pane the way its sidebar row does", async () => {
    await openTeamSession(local(), 'ORCA-12')

    expect(calls.reveal).toHaveBeenCalledWith('wt-7')
    expect(calls.focusPane).toHaveBeenCalledWith('tab-7', LEAF, {
      ackPaneKeyOnSuccess: `tab-7:${LEAF}`,
      flashFocusedPane: true,
      scrollToBottomIfOutputSinceLastView: true
    })
    expect(calls.rpc).not.toHaveBeenCalled()
    expect(calls.setTabViewMode).not.toHaveBeenCalled()
  })

  it('shows a terminal member as chat when Default view is Chat (ORCA-1687)', async () => {
    defaultViewChat = true
    tabsByWorktree = { 'wt-7': [{ id: 'tab-7', launchAgent: 'claude' }] }

    await openTeamSession(local(), 'ORCA-12')

    expect(calls.setTabViewMode).toHaveBeenCalledWith('u-7', 'chat')
  })

  it('asks the host to focus the terminal when this window has not loaded its tab', async () => {
    tabsByWorktree = {}
    hostId = 'runtime:env-9'
    calls.rpc.mockResolvedValue({ focus: {} })

    await openTeamSession(local(), 'ORCA-12')

    expect(calls.rpc).toHaveBeenCalledWith(
      { kind: 'environment', environmentId: 'env-9' },
      'terminal.focus',
      { terminal: 'term-7' },
      expect.anything()
    )
    expect(calls.toastError).not.toHaveBeenCalled()
  })

  it("reveals a paired host's member through this window's runtime", async () => {
    calls.rpc.mockResolvedValue({ focus: {} })

    await openTeamSession(
      local({ host: { kind: 'remote', name: 'mini', environmentId: 'env-1', reachable: true } }),
      'ORCA-12'
    )

    expect(calls.rpc).toHaveBeenCalledWith(
      { kind: 'local' },
      'terminal.revealPaired',
      { terminal: 'term-7', on: 'env-1' },
      expect.anything()
    )
    expect(calls.reveal).not.toHaveBeenCalled()
  })

  it('says it could not open the member when the host refuses', async () => {
    tabsByWorktree = {}
    calls.rpc.mockRejectedValue(new Error('terminal_handle_stale'))

    await openTeamSession(local(), 'ORCA-12')

    expect(calls.toastError).toHaveBeenCalledWith('Could not open ORCA-12')
  })

  it('says so without a call when a remote member has no paired host to open it through', async () => {
    tabsByWorktree = {}
    await openTeamSession(
      local({ host: { kind: 'remote', name: 'mini', environmentId: null, reachable: false } }),
      'ORCA-12'
    )

    expect(calls.rpc).not.toHaveBeenCalled()
    expect(calls.toastError).toHaveBeenCalledWith('Could not open ORCA-12')
  })

  it("opens a no-team SSH session from this window's own tabs", async () => {
    await openTeamSession(
      local({
        terminalHandle: null,
        host: { kind: 'remote', name: 'box', environmentId: null, reachable: true }
      }),
      'main'
    )

    expect(calls.reveal).toHaveBeenCalledWith('wt-7')
    expect(calls.focusPane).toHaveBeenCalledTimes(1)
    expect(calls.rpc).not.toHaveBeenCalled()
    expect(calls.toastError).not.toHaveBeenCalled()
  })

  it('opens a paired session with no terminal handle on its own host', async () => {
    await openTeamSession(
      local({
        terminalHandle: null,
        host: { kind: 'remote', name: 'mini', environmentId: 'env-1', reachable: true }
      }),
      'main'
    )

    expect(calls.reveal).toHaveBeenCalledWith('wt-7', { executionHostId: 'runtime:env-1' })
    expect(calls.focusPane).toHaveBeenCalledTimes(1)
    expect(calls.toastError).not.toHaveBeenCalled()
  })

  it('never focuses a guessed pane for a malformed key', async () => {
    await openTeamSession(local({ paneKey: 'tab-7:not-a-leaf', terminalHandle: null }), 'main')

    expect(calls.focusPane).not.toHaveBeenCalled()
    expect(calls.toastError).toHaveBeenCalledWith('Could not open main')
  })
})
