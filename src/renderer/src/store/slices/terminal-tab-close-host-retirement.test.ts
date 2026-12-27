import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockKill = vi.fn().mockResolvedValue(undefined)
const mockRetireClosedTab = vi.fn().mockResolvedValue(true)

vi.stubGlobal('window', {
  api: {
    pty: { kill: mockKill, retireClosedTab: mockRetireClosedTab },
    runtime: { call: vi.fn().mockResolvedValue({ ok: true, result: {} }) },
    runtimeEnvironments: { call: vi.fn() },
    gh: { enqueuePRRefresh: vi.fn().mockResolvedValue(true) }
  }
})

import { createTestStore, makeTab, makeWorktree, seedStore } from './store-test-helpers'

function storeWithDeadTab() {
  const store = createTestStore()
  seedStore(store, {
    worktreesByRepo: {
      repo1: [makeWorktree({ id: 'wt-1', repoId: 'repo1', path: '/repo/wt-1' })]
    },
    // Why no ptyIdsByTabId: the tab's PTY already died, so there is nothing to kill.
    tabsByWorktree: { 'wt-1': [makeTab({ id: 'tab-1', worktreeId: 'wt-1', ptyId: null })] }
  })
  return store
}

describe('closing a tab retires it in the host session (ORCA-1783)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('asks main to retire a tab the user closed even when no PTY is left to kill', () => {
    const store = storeWithDeadTab()

    store.getState().closeTab('tab-1')

    expect(mockKill).not.toHaveBeenCalled()
    expect(mockRetireClosedTab).toHaveBeenCalledWith('wt-1', 'tab-1')
  })

  it.each([
    ['cleanup', { reason: 'cleanup' as const }],
    ['a PTY exit', { reason: 'pty-exit' as const }],
    ['a paired host that owns the close', { remoteCloseOwnedByHost: true }]
  ])('leaves the host session to its owner after %s', (_label, opts) => {
    const store = storeWithDeadTab()

    store.getState().closeTab('tab-1', opts)

    expect(mockRetireClosedTab).not.toHaveBeenCalled()
  })
})
