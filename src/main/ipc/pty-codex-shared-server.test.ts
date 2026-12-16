import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), removeHandler: vi.fn() } }))

import { findLocalPaneRootPid, type PtyCodexSharedServerDeps } from './pty-codex-shared-server'

function deps(overrides: Partial<PtyCodexSharedServerDeps> = {}): PtyCodexSharedServerDeps {
  return {
    getPtyConnectionId: () => null,
    hasPtyProvider: () => true,
    listProviderProcesses: async () => [
      { id: 'local-1', cwd: '/w', title: 'zsh', rootProcessId: 4242 },
      { id: 'wsl-1', cwd: '/w', title: 'bash', rootProcessId: 77, wslDistro: 'Ubuntu' },
      { id: 'no-pid', cwd: '/w', title: 'zsh' }
    ],
    ...overrides
  }
}

describe('findLocalPaneRootPid', () => {
  it('returns the root shell of a pane on this computer', async () => {
    expect(await findLocalPaneRootPid(deps(), 'local-1')).toBe(4242)
  })

  it('refuses panes whose Codex state lives on another host', async () => {
    expect(
      await findLocalPaneRootPid(deps({ getPtyConnectionId: () => 'ssh-conn' }), 'local-1')
    ).toBeNull()
    expect(await findLocalPaneRootPid(deps(), 'wsl-1')).toBeNull()
  })

  it('refuses unknown ids and panes without a reported root process', async () => {
    expect(await findLocalPaneRootPid(deps(), 42)).toBeNull()
    expect(await findLocalPaneRootPid(deps({ hasPtyProvider: () => false }), 'local-1')).toBeNull()
    expect(await findLocalPaneRootPid(deps(), 'no-pid')).toBeNull()
    expect(await findLocalPaneRootPid(deps(), 'gone')).toBeNull()
  })
})
