import { describe, expect, it, vi } from 'vitest'

vi.mock('@/store', () => ({ useAppStore: { getState: () => ({}) } }))
vi.mock('../terminal/terminal-tab-actions', () => ({ closeTerminalTab: vi.fn() }))
vi.mock('@/lib/worktree-runtime-owner', () => ({
  getRuntimeEnvironmentIdForWorktree: (_state: unknown, worktreeId: string) =>
    worktreeId === 'paired-wt' ? 'env-1' : null
}))
vi.mock('@/store/slices/terminal-tab-retirement', () => ({
  buildTerminalTabRetirementPlans: (_state: unknown, tabIds: readonly string[]) =>
    new Map(tabIds.map((tabId) => [tabId, { localOrSshPtyIds: [`pty-${tabId}`] }]))
}))

import {
  collectWindowCloseTerminalTargets,
  endWindowCloseTerminalSessions
} from './window-close-terminal-sessions'

const tab = (id: string) => ({ id }) as never

describe('collectWindowCloseTerminalTargets', () => {
  it('targets local and SSH tabs and leaves paired-host panes alone', () => {
    const targets = collectWindowCloseTerminalTargets({
      tabsByWorktree: {
        'local-wt': [tab('local')],
        'ssh-wt': [tab('ssh')],
        'paired-wt': [tab('paired')]
      },
      ptyIdsByTabId: {
        local: ['pty-local'],
        ssh: ['pty-ssh'],
        paired: ['remote:env-1@@handle']
      }
    } as never)
    expect(targets).toEqual({
      tabIds: ['local', 'ssh'],
      ptyIds: ['pty-local', 'pty-ssh'],
      hasPairedHostTerminals: true
    })
  })
})

describe('endWindowCloseTerminalSessions', () => {
  it('kills every tab PTY and closes the tabs without a prompt or a reopen entry', async () => {
    const closeTab = vi.fn()
    const killPty = vi.fn(async () => {})
    await endWindowCloseTerminalSessions(['a', 'b'], {
      getState: () => ({}) as never,
      closeTab,
      killPty
    })
    expect(killPty.mock.calls).toEqual([['pty-a'], ['pty-b']])
    expect(closeTab.mock.calls).toEqual(
      ['a', 'b'].map((tabId) => [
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
    const result = await Promise.race([
      endWindowCloseTerminalSessions(['a'], {
        getState: () => ({}) as never,
        closeTab: vi.fn(),
        killPty: () => new Promise(() => {}),
        waitMs: 10
      }).then(() => 'settled'),
      new Promise((resolve) => setTimeout(() => resolve('hung'), 1_000))
    ])
    expect(result).toBe('settled')
  })
})
