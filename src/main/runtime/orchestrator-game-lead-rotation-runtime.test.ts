import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import {
  markClaudePtyExited,
  markClaudePtySpawned,
  markInjectedClaudePtySpawned
} from '../claude-accounts/live-pty-gate'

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
  { id: 'acct-default', email: 'default@example.com', authMethod: 'oauth' }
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
 * A host whose outgoing lead runs in `pty-old`; a launch with no account takes `acct-default`, as
 * the spawn gives a new tab the global selection. `refuse` names accounts a launch cannot use.
 */
function hostWithLead(opts: { refuse?: string[]; remote?: boolean } = {}) {
  vi.useFakeTimers({ toFake: ['setTimeout'] })
  const runtime = new OrcaRuntimeService(null)
  Object.assign(runtime, {
    accountServices: { claudeAccounts: { listAccounts: () => ({ accounts: ACCOUNTS }) } }
  })
  // Why the cast: the lead's wiring and pane lookups are private, and real panes need live PTYs.
  const internals = runtime as unknown as Internals
  vi.spyOn(internals.gameLeads, 'rotating').mockImplementation(async (_caller, rotate) =>
    rotate({ projectKey: 'project', outgoing: 'term_old' })
  )
  vi.spyOn(internals.gameLeads, 'liveLeadOf').mockResolvedValue('term_new')
  vi.spyOn(internals, 'resolveClaudeAccountPtyRecordForHandle').mockImplementation((handle) => ({
    ptyId: handle === 'term_old' ? 'pty-old' : 'pty-new',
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
    if (launch.claudeAccountId && opts.refuse?.includes(launch.claudeAccountId)) {
      throw new Error('That Claude account no longer exists.')
    }
    if (launch.claudeAccountId) {
      markInjectedClaudePtySpawned('pty-new', launch.claudeAccountId)
    } else {
      markClaudePtySpawned('pty-new', 'acct-default')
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

  it('keeps a lead on the default account on that account, named for the launch', async () => {
    const { runtime, launches } = hostWithLead()
    markClaudePtySpawned('pty-old', 'acct-default')

    await expect(runtime.rotateGameLead(CALLER)).resolves.not.toHaveProperty('accountNote')
    expect(launches.map((one) => one.claudeAccountId)).toEqual(['acct-default'])
  })

  it('says in the output and the Inbox which account the fresh lead got when the outgoing one is gone', async () => {
    const { runtime, launches, askOwner } = hostWithLead({ refuse: ['acct-lead'] })
    markInjectedClaudePtySpawned('pty-old', 'acct-lead')
    const note =
      'The fresh lead runs on default@example.com, not on lead@example.com like the outgoing lead: Orca could not open a tab on lead@example.com (That Claude account no longer exists.).'

    await expect(runtime.rotateGameLead(CALLER)).resolves.toEqual({
      rotated: true,
      lead: 'term_new',
      closed: 'term_old',
      accountNote: note
    })
    expect(launches.map((one) => one.claudeAccountId)).toEqual(['acct-lead', undefined])
    expect(askOwner).toHaveBeenCalledWith(
      expect.objectContaining({ question: `Orca started a fresh lead term_new. ${note}` })
    )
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
