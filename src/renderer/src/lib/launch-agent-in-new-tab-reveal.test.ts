// ORCA-1192: an agent launch brings its row into view, passively, on local and paired hosts.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createTab: vi.fn(() => ({ id: 'tab-new' })),
  createWebRuntimeSessionTerminal: vi.fn(),
  isWebRuntimeSessionActive: vi.fn(() => false),
  revealWorktreeInSidebar: vi.fn()
}))

const worktree = {
  id: 'wt-1',
  repoId: 'repo-1',
  projectId: 'repo-1',
  path: '/repo/worktree',
  displayName: 'main'
}

const store = {
  settings: {
    agentCmdOverrides: {},
    agentDefaultArgs: {},
    agentDefaultEnv: {},
    activeRuntimeEnvironmentId: null as string | null
  },
  projects: [{ id: 'repo-1', localWindowsRuntimePreference: { kind: 'inherit-global' as const } }],
  repos: [{ id: 'repo-1', connectionId: null, path: '/repo' }],
  worktreesByRepo: { 'repo-1': [worktree] },
  tabsByWorktree: { 'wt-1': [{ id: 'tab-new' }] },
  openFiles: [],
  browserTabsByWorktree: {},
  tabBarOrderByWorktree: {},
  terminalLayoutsByTabId: {},
  ptyIdsByTabId: {},
  sshConnectionStates: new Map(),
  transientClearedAgentStatusConnectionIds: {},
  pendingRevealWorktree: null,
  allWorktrees: () => [worktree],
  createTab: mocks.createTab,
  closeTab: vi.fn(),
  queueTabStartupCommand: vi.fn(),
  setActiveTabType: vi.fn(),
  setActiveTabTypeForWorktree: vi.fn(),
  setTabBarOrder: vi.fn(),
  revealWorktreeInSidebar: mocks.revealWorktreeInSidebar,
  setAgentStatus: vi.fn(),
  seedNativeChatLaunchPrompt: vi.fn(),
  markNativeChatLaunchPromptFailed: vi.fn()
}

vi.mock('@/store', () => ({ useAppStore: { getState: () => store } }))
vi.mock('sonner', () => ({ toast: { message: vi.fn(), error: vi.fn() } }))
vi.mock('@/lib/telemetry', () => ({
  track: vi.fn(),
  tuiAgentToAgentKind: (agent: string) => agent
}))
vi.mock('@/runtime/web-runtime-session', () => ({
  createWebRuntimeSessionTerminal: mocks.createWebRuntimeSessionTerminal,
  isWebRuntimeSessionActive: mocks.isWebRuntimeSessionActive,
  isWebTerminalSurfaceTabId: vi.fn(() => false)
}))

describe('launchAgentInNewTab sidebar reveal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.isWebRuntimeSessionActive.mockReturnValue(false)
    mocks.createWebRuntimeSessionTerminal.mockResolvedValue({ status: 'created' })
    store.settings.activeRuntimeEnvironmentId = null
  })

  it('brings the launch target row into view without taking focus', async () => {
    const { launchAgentInNewTab } = await import('./launch-agent-in-new-tab')

    launchAgentInNewTab({ agent: 'claude', worktreeId: 'wt-1' })

    expect(mocks.createTab).toHaveBeenCalled()
    expect(mocks.revealWorktreeInSidebar).toHaveBeenCalledWith('wt-1', { passive: true })
  })

  it('brings a paired-host launch row into view too', async () => {
    mocks.isWebRuntimeSessionActive.mockReturnValue(true)
    store.settings.activeRuntimeEnvironmentId = 'web-runtime'
    const { launchAgentInNewTab } = await import('./launch-agent-in-new-tab')

    launchAgentInNewTab({ agent: 'codex', worktreeId: 'wt-1' })

    expect(mocks.createWebRuntimeSessionTerminal).toHaveBeenCalled()
    expect(mocks.createTab).not.toHaveBeenCalled()
    expect(mocks.revealWorktreeInSidebar).toHaveBeenCalledWith('wt-1', { passive: true })
  })
})
