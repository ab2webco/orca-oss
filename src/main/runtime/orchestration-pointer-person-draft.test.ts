import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => tmpdir()), isPackaged: false },
  BrowserWindow: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  webContents: { fromId: vi.fn(() => null) }
}))

const TAB_ID = '55555555-5555-4555-8555-555555555555'
const LEAF_ID = '66666666-6666-4666-8666-666666666666'
const PANE_KEY = `${TAB_ID}:${LEAF_ID}`
const PTY_ID = 'pty-orca-1162'
const TERMINAL_HANDLE = 'term_orca_1162_lead'
const WORKTREE_ID = 'repo-orca-1162::/tmp/orca-1162'
const temporaryDirectories: string[] = []

function createLeadPane(): {
  runtime: OrcaRuntimeService
  db: OrchestrationDb
  write: ReturnType<typeof vi.fn>
  sendRunMail: (subject: string) => void
} {
  const directory = mkdtempSync(join(tmpdir(), 'orca-1162-draft-'))
  temporaryDirectories.push(directory)
  const db = new OrchestrationDb(join(directory, 'orchestration.db'))
  const runtime = new OrcaRuntimeService(null, undefined, {
    attestAgentHookCompatibilityAuthority: ({ paneKey }) =>
      paneKey === PANE_KEY ? { paneKey, source: 'current_hook' } : null
  })
  const write = vi.fn(() => true)
  runtime.setOrchestrationDb(db)
  runtime.setPtyController({ write, kill: vi.fn(), getForegroundProcess: async () => null })
  runtime.registerPty(PTY_ID, WORKTREE_ID, null, {
    tabId: TAB_ID,
    leafId: LEAF_ID,
    incarnationId: 'orca-1162-incarnation',
    agentLaunchAuthority: { launchToken: 'orca-1162-launch', launchAgent: 'codex' }
  })
  runtime.registerPreAllocatedHandleForPty(PTY_ID, TERMINAL_HANDLE)
  runtime.attachWindow(1)
  runtime.syncWindowGraph(1, {
    tabs: [
      {
        tabId: TAB_ID,
        worktreeId: WORKTREE_ID,
        title: 'Codex',
        activeLeafId: LEAF_ID,
        layout: null
      }
    ],
    leaves: [
      { tabId: TAB_ID, worktreeId: WORKTREE_ID, leafId: LEAF_ID, paneRuntimeId: 1, ptyId: PTY_ID }
    ]
  })
  // The lead pane is the one the owner types into, so the mail goes to its Run.
  const run = db.createRun({
    objective: 'ORCA-1162 lead',
    coordinatorHandle: TERMINAL_HANDLE,
    coordinatorPaneKey: PANE_KEY
  })
  const sendRunMail = (subject: string): void => {
    const message = db.insertMessage({
      from: 'term_member',
      to: `run:${run.id}`,
      subject,
      type: 'worker_done',
      runId: run.id,
      deliveryContract: 'current_delivery'
    })
    runtime.notifyMessageArrived(`run:${run.id}`, message.type)
  }
  return { runtime, db, write, sendRunMail }
}

async function driveToLiveIdle(runtime: OrcaRuntimeService): Promise<void> {
  await runtime.listTerminals()
  runtime.onPtyData(PTY_ID, '\x1b]0;Codex working\x07', 1)
  runtime.onPtyData(PTY_ID, '\x1b]0;Codex done\x07', 2)
  await Promise.resolve()
}

function pointerWrites(write: ReturnType<typeof vi.fn>): string[] {
  return write.mock.calls
    .map(([, payload]) => String(payload))
    .filter((payload) => payload.includes('orca orchestration check'))
}

function submits(write: ReturnType<typeof vi.fn>): number {
  return write.mock.calls.filter(([, payload]) => payload === '\r').length
}

describe('mail pointer and a person draft in the pane (ORCA-1162)', () => {
  afterEach(() => {
    vi.useRealTimers()
    for (const directory of temporaryDirectories.splice(0)) {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('never writes or submits over a draft the person typed into the idle lead pane', async () => {
    vi.useFakeTimers()
    const { runtime, db, write, sendRunMail } = createLeadPane()
    await driveToLiveIdle(runtime)

    runtime.notePersonTerminalInput(PTY_ID, 'please also check the')
    sendRunMail('Done while the owner types')
    await vi.advanceTimersByTimeAsync(5_000)

    expect(pointerWrites(write)).toEqual([])
    expect(submits(write)).toBe(0)
    db.close()
  })

  it('points once the person clears the draft', async () => {
    vi.useFakeTimers()
    const { runtime, db, write, sendRunMail } = createLeadPane()
    await driveToLiveIdle(runtime)

    runtime.notePersonTerminalInput(PTY_ID, 'ab')
    sendRunMail('Held behind a draft')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(pointerWrites(write)).toEqual([])

    runtime.notePersonTerminalInput(PTY_ID, '\x7f\x7f')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(pointerWrites(write)).toEqual([expect.stringContaining('1 orchestration message')])
    expect(submits(write)).toBe(1)
    db.close()
  })

  it('points after the person submits the draft and the agent is idle again', async () => {
    vi.useFakeTimers()
    const { runtime, db, write, sendRunMail } = createLeadPane()
    await driveToLiveIdle(runtime)

    runtime.notePersonTerminalInput(PTY_ID, 'ship it')
    sendRunMail('Held until submit')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(pointerWrites(write)).toEqual([])

    runtime.notePersonTerminalInput(PTY_ID, '\r')
    runtime.onPtyData(PTY_ID, '\x1b]0;Codex working\x07', 3)
    await vi.advanceTimersByTimeAsync(3_000)
    // The submitted turn is still running, so the pointer waits for its idle.
    expect(pointerWrites(write)).toEqual([])

    runtime.onPtyData(PTY_ID, '\x1b]0;Codex done\x07', 4)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(pointerWrites(write)).toEqual([expect.stringContaining('1 orchestration message')])
    expect(submits(write)).toBe(1)
    db.close()
  })

  it('does not press Enter when the person starts typing after the pointer landed', async () => {
    vi.useFakeTimers()
    const { runtime, db, write, sendRunMail } = createLeadPane()
    await driveToLiveIdle(runtime)

    sendRunMail('Pointer then typing')
    await vi.advanceTimersByTimeAsync(0)
    expect(pointerWrites(write)).toHaveLength(1)

    runtime.notePersonTerminalInput(PTY_ID, 'w')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(submits(write)).toBe(0)
    db.close()
  })

  it('still points at once when the person already submitted what they typed', async () => {
    vi.useFakeTimers()
    const { runtime, db, write, sendRunMail } = createLeadPane()
    await driveToLiveIdle(runtime)

    runtime.notePersonTerminalInput(PTY_ID, 'status\r')
    runtime.notePersonTerminalInput(PTY_ID, '\x1b[I')
    sendRunMail('Empty prompt')
    await vi.advanceTimersByTimeAsync(0)
    expect(pointerWrites(write)).toEqual([expect.stringContaining('1 orchestration message')])
    await vi.advanceTimersByTimeAsync(600)
    expect(submits(write)).toBe(1)
    db.close()
  })
})
