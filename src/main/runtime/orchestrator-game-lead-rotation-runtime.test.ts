import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import {
  markClaudePtyExited,
  markClaudePtySpawned,
  markInjectedClaudePtySpawned
} from '../claude-accounts/live-pty-gate'
import { hasLiveSharedClaudePtysForAccount } from '../claude-accounts/live-pty-account-ownership'
import { createGlobalTerminalLaunchBlockError } from '../claude-accounts/live-pty-blocker-description'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null), getAllWindows: vi.fn(() => []) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => userData.dir) }
}))
// Why: the new tab's Claude readiness needs a live PTY; the account is what this suite checks.
vi.mock('./agent-startup-prompt', () => ({ submitAgentStartupPrompt: vi.fn(async () => {}) }))

import { OrcaRuntimeService } from './orca-runtime'

userData.dir = mkdtempSync(join(tmpdir(), 'orca-lead-rotation-runtime-'))
afterAll(() => rmSync(userData.dir, { recursive: true, force: true }))
afterEach(() => {
  markClaudePtyExited('pty-old')
  markClaudePtyExited('pty-new')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const ACCOUNTS = [
  { id: 'acct-lead', email: 'lead@example.com', authMethod: 'oauth' },
  { id: 'acct-default', email: 'default@example.com', authMethod: 'oauth' },
  { id: 'acct-token', email: 'token@example.com', authMethod: 'oauth', longLivedToken: true }
]
const EMPTY_PROMPT = ['● Done.', '', '─'.repeat(40), '❯ ', '─'.repeat(40), '  ? for shortcuts']

type Launch = { agent: string; prompt: string; claudeAccountId?: string }
type Internals = {
  gameLeads: {
    rotating: (
      caller: unknown,
      rotate: (lead: { projectKey: string; outgoing: string }) => Promise<unknown>
    ) => Promise<unknown>
    liveLeadOf: (projectKey: string) => Promise<string | null>
  }
  resolveClaudeAccountPtyRecordForHandle: (handle: string) => unknown
  getPaneKeyForTerminalHandle: (handle: string) => string | null
  getTerminalWorktreeIdForPaneKey: (paneKey: string) => string | null
}

/**
 * A host whose outgoing lead runs in `pty-old`; a launch with no account takes the default, as the
 * spawn gives a new tab the global selection. A launch naming an account refuses what the host does:
 * a removed account, and an OAuth account a live shared pane holds. `launchError` fails every launch.
 */
function hostWithLead(opts: { remote?: boolean; launchError?: string } = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  const runtime = new OrcaRuntimeService(null)
  const activeAccountId = 'acct-default'
  Object.assign(runtime, {
    accountServices: {
      claudeAccounts: { listAccounts: () => ({ accounts: ACCOUNTS, activeAccountId }) }
    }
  })
  // Why the cast: the lead's wiring and pane lookups are private, and real panes need live PTYs.
  const internals = runtime as unknown as Internals
  vi.spyOn(internals.gameLeads, 'rotating').mockImplementation(async (_caller, rotate) =>
    rotate({ projectKey: 'project', outgoing: 'term_old' })
  )
  vi.spyOn(internals.gameLeads, 'liveLeadOf').mockResolvedValue('term_new')
  vi.spyOn(internals, 'resolveClaudeAccountPtyRecordForHandle').mockImplementation((handle) => ({
    ptyId: handle === 'term_old' ? 'pty-old' : 'pty-new',
    worktreeId: 'wt-lead',
    connected: true,
    connectionId: opts.remote && handle === 'term_old' ? 'ssh-1' : null
  }))
  vi.spyOn(internals, 'getPaneKeyForTerminalHandle').mockReturnValue('tab-1:old')
  vi.spyOn(internals, 'getTerminalWorktreeIdForPaneKey').mockReturnValue('wt-lead')
  vi.spyOn(runtime, 'readTerminal').mockResolvedValue({ tail: EMPTY_PROMPT } as never)
  vi.spyOn(runtime, 'closeTerminal').mockResolvedValue({} as never)
  const askOwner = vi.fn(async (_question: { question: string }) => ({}))
  vi.spyOn(runtime, 'getGameBoard').mockReturnValue({ askOwner } as never)
  const launches: Launch[] = []
  vi.spyOn(runtime, 'launchAgentTerminal').mockImplementation(async (_worktree, launch) => {
    launches.push(launch as Launch)
    if (opts.launchError) {
      throw new Error(opts.launchError)
    }
    const named = ACCOUNTS.find((one) => one.id === launch.claudeAccountId)
    if (launch.claudeAccountId && !named) {
      throw new Error('That Claude account no longer exists.')
    }
    if (named && !named.longLivedToken && hasLiveSharedClaudePtysForAccount(named.id)) {
      throw createGlobalTerminalLaunchBlockError(named.id)
    }
    if (named) {
      markInjectedClaudePtySpawned('pty-new', named.id)
    } else {
      markClaudePtySpawned('pty-new', activeAccountId)
    }
    return { handle: 'term_new' } as never
  })
  return { runtime, launches, askOwner }
}

const CALLER = { worktreeId: 'wt-lead', terminalHandle: 'term_old' }

// ORCA-1837: the fresh lead opened on the default account, which lacked the project's tools.
describe('orca game rotate-lead keeps the Claude account of the outgoing lead', () => {
  it('opens the fresh lead on the account the outgoing lead is pinned to', async () => {
    const { runtime, launches, askOwner } = hostWithLead()
    markInjectedClaudePtySpawned('pty-old', 'acct-lead')

    await expect(runtime.rotateGameLead(CALLER)).resolves.toEqual({
      rotated: true,
      lead: 'term_new',
      closed: 'term_old'
    })
    expect(launches).toEqual([
      { agent: 'claude-agent-teams', prompt: '', claudeAccountId: 'acct-lead' }
    ])
    expect(askOwner).not.toHaveBeenCalled()
  })

  it('names no account for a shared lead on the account a new tab here gets anyway', async () => {
    const { runtime, launches, askOwner } = hostWithLead()
    markClaudePtySpawned('pty-old', 'acct-default')

    await expect(runtime.rotateGameLead(CALLER)).resolves.toEqual({
      rotated: true,
      lead: 'term_new',
      closed: 'term_old'
    })
    expect(launches.map((one) => one.claudeAccountId)).toEqual([undefined])
    expect(askOwner).not.toHaveBeenCalled()
  })

  it('names a shared lead account when the default moved on, and says so when the host refuses it', async () => {
    const { runtime, launches, askOwner } = hostWithLead()
    markClaudePtySpawned('pty-old', 'acct-lead')

    const rotation = await runtime.rotateGameLead(CALLER)

    expect(launches.map((one) => one.claudeAccountId)).toEqual(['acct-lead', undefined])
    expect(rotation).toMatchObject({
      rotated: true,
      accountNote: expect.stringMatching(
        /^The fresh lead runs on default@example\.com, not on lead@example\.com like the outgoing lead: Orca could not open a tab on lead@example\.com \(This Claude account is already in use by a global terminal/
      )
    })
    expect(askOwner).toHaveBeenCalledTimes(1)
  })

  it('keeps a shared lead on its long-lived-token account, which the host does not refuse', async () => {
    const { runtime, launches, askOwner } = hostWithLead()
    markClaudePtySpawned('pty-old', 'acct-token')

    await expect(runtime.rotateGameLead(CALLER)).resolves.not.toHaveProperty('accountNote')
    expect(launches.map((one) => one.claudeAccountId)).toEqual(['acct-token'])
    expect(askOwner).not.toHaveBeenCalled()
  })

  it('says in the output and the Inbox which account the fresh lead got when the outgoing one is gone', async () => {
    const { runtime, launches, askOwner } = hostWithLead()
    markInjectedClaudePtySpawned('pty-old', 'acct-removed')
    const note =
      'The fresh lead runs on default@example.com, not on acct-removed like the outgoing lead: Orca could not open a tab on acct-removed (That Claude account no longer exists.).'

    await expect(runtime.rotateGameLead(CALLER)).resolves.toEqual({
      rotated: true,
      lead: 'term_new',
      closed: 'term_old',
      accountNote: note
    })
    expect(launches.map((one) => one.claudeAccountId)).toEqual(['acct-removed', undefined])
    expect(askOwner).toHaveBeenCalledWith(
      expect.objectContaining({ question: `Orca started a fresh lead term_new. ${note}` })
    )
  })

  it('fails the rotation and keeps the outgoing lead when the launch fails for another cause', async () => {
    const { runtime, launches, askOwner } = hostWithLead({ launchError: 'worktree_not_found' })
    markInjectedClaudePtySpawned('pty-old', 'acct-lead')

    await expect(runtime.rotateGameLead(CALLER)).rejects.toThrow('worktree_not_found')
    expect(launches.map((one) => one.claudeAccountId)).toEqual(['acct-lead'])
    expect(runtime.closeTerminal).not.toHaveBeenCalled()
    expect(askOwner).not.toHaveBeenCalled()
  })

  it("says so when the outgoing lead ran on the machine's own login and a new tab gets another", async () => {
    const { runtime, askOwner } = hostWithLead()
    markClaudePtySpawned('pty-old', null)

    await expect(runtime.rotateGameLead(CALLER)).resolves.toMatchObject({
      rotated: true,
      accountNote:
        "The fresh lead runs on default@example.com, not on this machine's own Claude login like the outgoing lead: Orca opens a new tab on default@example.com here, because it is pinned to this workspace or chosen as the default Claude account."
    })
    expect(askOwner).toHaveBeenCalledTimes(1)
  })

  it('names no account for an SSH lead, whose Claude logs in on the remote host', async () => {
    const { runtime, launches, askOwner } = hostWithLead({ remote: true })

    await expect(runtime.rotateGameLead(CALLER)).resolves.not.toHaveProperty('accountNote')
    expect(launches.map((one) => one.claudeAccountId)).toEqual([undefined])
    expect(askOwner).not.toHaveBeenCalled()
  })
})

// ORCA-1837: the plain-tab offer names a shared pane's account only when a new tab here would get another.
describe("a pane's Claude account report says what a new tab beside it gets", () => {
  it('is the default for a local pane, and the workspace pin when there is one', async () => {
    const { runtime } = hostWithLead()
    markClaudePtySpawned('pty-old', 'acct-lead')

    await expect(runtime.getTerminalClaudeAccount('term_old')).resolves.toMatchObject({
      ownership: { state: 'account', accountId: 'acct-lead', pinned: false },
      newTabAccountId: 'acct-default'
    })

    Object.assign(runtime, {
      store: {
        getWorktreeMeta: (id: string) =>
          id === 'wt-lead' ? { claudeAccountId: 'acct-token' } : undefined
      }
    })
    await expect(runtime.getTerminalClaudeAccount('term_old')).resolves.toMatchObject({
      newTabAccountId: 'acct-token'
    })
  })

  it('is left out for an SSH pane, whose new tab logs in on the remote host', async () => {
    const { runtime } = hostWithLead({ remote: true })

    await expect(runtime.getTerminalClaudeAccount('term_old')).resolves.not.toHaveProperty(
      'newTabAccountId'
    )
  })
})
