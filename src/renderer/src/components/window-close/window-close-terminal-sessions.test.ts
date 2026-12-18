import { describe, expect, it, vi } from 'vitest'
import type { AppState } from '@/store'

vi.mock('@/store', () => ({ useAppStore: { getState: () => ({}) } }))
vi.mock('../terminal/terminal-tab-actions', () => ({ closeTerminalTab: vi.fn() }))

import {
  collectWindowCloseTerminalTargets,
  endWindowCloseTerminalSessions,
  hasRunningWindowCloseTerminals
} from './window-close-terminal-sessions'

const SSH_PTY = 'ssh:conn-1@@pty-ssh'

function tab(id: string, worktreeId: string, ptyId: string) {
  return {
    id,
    worktreeId,
    ptyId,
    title: id,
    customTitle: null,
    color: null,
    sortOrder: 0,
    createdAt: 0
  }
}

function worktree(id: string, repoId: string, hostId: string, runtimeOwnerEnvironmentId?: string) {
  return { id, repoId, path: `/srv/${id}`, hostId, runtimeOwnerEnvironmentId }
}

// Why real host shapes: an SSH worktree only differs from a local one by its repo's
// connection, so the test must route it through the real retirement planner.
function windowState(): AppState {
  return {
    repos: [
      { id: 'repo-local', connectionId: null, executionHostId: 'local' },
      { id: 'repo-ssh', connectionId: 'conn-1', executionHostId: 'ssh:conn-1' },
      { id: 'repo-paired', connectionId: null, executionHostId: 'local' }
    ],
    worktreesByRepo: {
      'repo-local': [worktree('local-wt', 'repo-local', 'local')],
      'repo-ssh': [worktree('ssh-wt', 'repo-ssh', 'ssh:conn-1')],
      'repo-paired': [worktree('paired-wt', 'repo-paired', 'local', 'env-1')]
    },
    tabsByWorktree: {
      'local-wt': [tab('local', 'local-wt', 'pty-local')],
      'ssh-wt': [tab('ssh', 'ssh-wt', SSH_PTY)],
      // A plain PTY id: only the paired-worktree check can keep this tab out.
      'paired-wt': [tab('paired', 'paired-wt', 'pty-paired')]
    },
    unifiedTabsByWorktree: {},
    ptyIdsByTabId: { local: ['pty-local'], ssh: [SSH_PTY], paired: ['pty-paired'] },
    terminalLayoutsByTabId: {},
    lastKnownRelayPtyIdByTabId: {},
    deferredSshSessionIdsByTabId: {},
    pendingReconnectPtyIdByTabId: {}
  } as unknown as AppState
}

describe('collectWindowCloseTerminalTargets', () => {
  it('targets local and SSH tabs and leaves paired-host panes alone', () => {
    expect(collectWindowCloseTerminalTargets(windowState())).toEqual({
      tabIds: ['local', 'ssh'],
      ptyIds: ['pty-local', SSH_PTY],
      hasPairedHostTerminals: true
    })
  })

  it('leaves a paired-host tab holding a remote-runtime PTY alone', () => {
    const state = windowState()
    state.ptyIdsByTabId = { ...state.ptyIdsByTabId, local: ['remote:env-1@@handle'] }
    const targets = collectWindowCloseTerminalTargets(state)
    expect(targets.tabIds).toEqual(['ssh'])
    expect(targets.hasPairedHostTerminals).toBe(true)
  })
})

describe('hasRunningWindowCloseTerminals', () => {
  it('asks when a probe never answers, as on a stalled SSH relay', async () => {
    const started = Date.now()
    const running = await hasRunningWindowCloseTerminals([SSH_PTY], {
      hasChildProcesses: () => new Promise(() => {}),
      probeWaitMs: 10
    })
    expect(running).toBe(true)
    expect(Date.now() - started).toBeLessThan(1_000)
  })

  it('closes without asking when every probe answers idle or fails', async () => {
    const running = await hasRunningWindowCloseTerminals(['pty-local', SSH_PTY], {
      hasChildProcesses: async (ptyId) => {
        if (ptyId === SSH_PTY) {
          throw new Error('gone')
        }
        return false
      },
      probeWaitMs: 1_000
    })
    expect(running).toBe(false)
  })
})

describe('endWindowCloseTerminalSessions', () => {
  it('kills the local and SSH PTYs and closes the tabs without a prompt or a reopen entry', async () => {
    const state = windowState()
    const { tabIds } = collectWindowCloseTerminalTargets(state)
    const closeTab = vi.fn()
    const killPty = vi.fn(async () => {})
    await endWindowCloseTerminalSessions(tabIds, { getState: () => state, closeTab, killPty })
    expect(killPty.mock.calls).toEqual([['pty-local'], [SSH_PTY]])
    expect(closeTab.mock.calls).toEqual(
      ['local', 'ssh'].map((tabId) => [
        tabId,
        {
          force: true,
          skipRunningProcessConfirm: true,
          captureRecentlyClosed: false,
          localPtyTeardownOwnedExternally: true
        }
      ])
    )
  })

  it('lets the window close once the wait runs out on a kill that never answers', async () => {
    const state = windowState()
    const result = await Promise.race([
      endWindowCloseTerminalSessions(['local'], {
        getState: () => state,
        closeTab: vi.fn(),
        killPty: () => new Promise(() => {}),
        waitMs: 10
      }).then(() => 'settled'),
      new Promise((resolve) => setTimeout(() => resolve('hung'), 1_000))
    ])
    expect(result).toBe('settled')
  })
})
