import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getCodexPaneAccount, probeCodexSharedServer } = vi.hoisted(() => ({
  getCodexPaneAccount: vi.fn(),
  probeCodexSharedServer: vi.fn()
}))

vi.mock('./codex-pane-account-registry', () => ({ getCodexPaneAccount }))
vi.mock('./codex-shared-server-probe', () => ({ probeCodexSharedServer }))
vi.mock('./codex-home-paths', () => ({ getSystemCodexHomePath: () => '/home/me/.codex' }))

import {
  findPaneCodexCommand,
  isPaneCodexOnSharedServer,
  resolveCodexPaneHome
} from './codex-shared-server-pane'

const SHELL = 100
const rows = (codexCommand: string) => [
  { pid: SHELL, ppid: 1, command: '-zsh' },
  { pid: 200, ppid: SHELL, command: codexCommand },
  { pid: 300, ppid: 200, command: '/home/me/.codex/packages/standalone/current/bin/codex' },
  { pid: 400, ppid: 1, command: 'codex --no-daemon' }
]

beforeEach(() => {
  getCodexPaneAccount.mockReset()
  probeCodexSharedServer.mockReset()
})

describe('findPaneCodexCommand', () => {
  it('takes the outermost Codex under the pane shell and ignores other panes', () => {
    expect(findPaneCodexCommand(rows('node /usr/bin/codex resume'), SHELL)).toBe(
      'node /usr/bin/codex resume'
    )
    expect(findPaneCodexCommand([{ pid: 200, ppid: SHELL, command: 'vim' }], SHELL)).toBeNull()
  })
})

describe('resolveCodexPaneHome', () => {
  it('probes only a host pane that runs on the real ~/.codex', () => {
    getCodexPaneAccount.mockReturnValue({ selectionKey: 'host', homeRoute: 'real-home' })
    expect(resolveCodexPaneHome('pty-1')).toBe('/home/me/.codex')
    for (const homeRoute of ['shared-home', 'account-home', 'custom-home', undefined]) {
      getCodexPaneAccount.mockReturnValue({ selectionKey: 'host', homeRoute })
      expect(resolveCodexPaneHome('pty-1')).toBeNull()
    }
    getCodexPaneAccount.mockReturnValue({ selectionKey: 'wsl:Ubuntu', homeRoute: 'wsl-home' })
    expect(resolveCodexPaneHome('pty-1')).toBeNull()
    getCodexPaneAccount.mockReturnValue(null)
    expect(resolveCodexPaneHome('pty-1')).toBeNull()
  })
})

describe.runIf(process.platform !== 'win32')('isPaneCodexOnSharedServer', () => {
  beforeEach(() => {
    getCodexPaneAccount.mockReturnValue({ selectionKey: 'host', homeRoute: 'real-home' })
  })

  it('is true for a typed codex while its home has a live shared server', async () => {
    probeCodexSharedServer.mockResolvedValue('live')
    expect(await isPaneCodexOnSharedServer('pty-1', SHELL, async () => rows('codex'))).toBe(true)
    expect(probeCodexSharedServer).toHaveBeenCalledWith('/home/me/.codex')
  })

  it('is false when the pane runs its own server or none is live', async () => {
    probeCodexSharedServer.mockResolvedValue('live')
    expect(
      await isPaneCodexOnSharedServer('pty-1', SHELL, async () => rows('codex --no-daemon'))
    ).toBe(false)
    probeCodexSharedServer.mockResolvedValue('unknown')
    expect(await isPaneCodexOnSharedServer('pty-1', SHELL, async () => rows('codex'))).toBe(false)
  })
})
