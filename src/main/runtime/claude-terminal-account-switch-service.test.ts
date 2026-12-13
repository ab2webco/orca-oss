import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../claude-accounts/managed-vault-authentication', () => ({
  // Why never resolving: holds the first switch in flight, before any Ctrl+C.
  isManagedClaudeVaultAuthenticated: () => new Promise(() => {})
}))
vi.mock('../claude-accounts/session-failover', () => ({
  hasClaudeSessionTranscript: () => true
}))

import {
  attachClaudeTerminalAccountSwitchServices,
  resetClaudeTerminalAccountSwitchOperations,
  runClaudeTerminalAccountSwitchToEnd,
  startClaudeTerminalAccountSwitch
} from './claude-terminal-account-switch-service'
import type { OrcaRuntimeService } from './orca-runtime'

afterEach(() => {
  attachClaudeTerminalAccountSwitchServices(null)
  resetClaudeTerminalAccountSwitchOperations()
})

function runtimeWithOnePane(): OrcaRuntimeService {
  attachClaudeTerminalAccountSwitchServices({
    getSettings: () => ({
      claudeManagedAccounts: [
        { id: 'acct-target', email: 'target@example.com', authMethod: 'oauth' }
      ] as never,
      terminalWindowsShell: null
    }),
    prepareClaudeAuth: async () => ({}) as never,
    getPtyClaudeAccountId: () => 'acct-source'
  })
  return {
    snapshotClaudeTerminalSwitchTarget: async () => ({
      ok: true,
      terminal: 'term_member',
      ptyId: 'pty-1',
      paneKey: 'tab-1:1',
      worktreeId: 'wt-1',
      cwd: '/repo',
      launchConfig: { agentCommand: 'claude' },
      isWsl: false,
      wslDistro: null,
      remoteConnectionId: null,
      providerSession: { agent: 'claude', id: 'session-1' }
    })
  } as unknown as OrcaRuntimeService
}

describe('startClaudeTerminalAccountSwitch', () => {
  it('refuses a second switch for a terminal another switch is still moving', async () => {
    const runtime = runtimeWithOnePane()
    const request = {
      target: { kind: 'handle', terminal: 'term_member' },
      targetAccountId: 'acct-target'
    } as const

    await startClaudeTerminalAccountSwitch(runtime, request)

    await expect(startClaudeTerminalAccountSwitch(runtime, request)).rejects.toMatchObject({
      reason: 'concurrent'
    })
    await expect(
      runClaudeTerminalAccountSwitchToEnd(runtime, {
        terminal: 'term_member',
        targetAccountId: 'acct-target'
      })
    ).resolves.toMatchObject({ ok: false, concurrent: true })
  })
})
