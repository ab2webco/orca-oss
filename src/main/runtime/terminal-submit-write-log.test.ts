import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'
import {
  createTerminalSubmitWriteLog,
  type TerminalSubmitWriteRecord
} from './terminal-submit-write-log'

vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => tmpdir()), isPackaged: false },
  BrowserWindow: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  webContents: { fromId: vi.fn(() => null) }
}))

const TAB_ID = '77777777-7777-4777-8777-777777777777'
const LEAF_ID = '88888888-8888-4888-8888-888888888888'
const PANE_KEY = `${TAB_ID}:${LEAF_ID}`
const PTY_ID = 'pty-orca-1663'
const HANDLE = 'term_orca_1663_lead'
const WORKTREE_ID = 'repo-orca-1663::/tmp/orca-1663'
const DRAFT = 'secret half typed draft'
const temporaryDirectories: string[] = []

function createPane(options: { agent: boolean }): {
  runtime: OrcaRuntimeService
  db: OrchestrationDb
  records: TerminalSubmitWriteRecord[]
  sendRunMail: () => void
} {
  const directory = mkdtempSync(join(tmpdir(), 'orca-1663-submit-'))
  temporaryDirectories.push(directory)
  const db = new OrchestrationDb(join(directory, 'orchestration.db'))
  const runtime = new OrcaRuntimeService(null, undefined, {
    attestAgentHookCompatibilityAuthority: ({ paneKey }) =>
      paneKey === PANE_KEY ? { paneKey, source: 'current_hook' } : null
  })
  const records: TerminalSubmitWriteRecord[] = []
  runtime.setTerminalSubmitWriteLog({ push: (record) => records.push(record), close: () => {} })
  runtime.setOrchestrationDb(db)
  runtime.setPtyController({
    write: vi.fn(() => true),
    kill: vi.fn(),
    getForegroundProcess: async () => null
  })
  runtime.registerPty(PTY_ID, WORKTREE_ID, null, {
    tabId: TAB_ID,
    leafId: LEAF_ID,
    incarnationId: 'orca-1663-incarnation',
    ...(options.agent
      ? { agentLaunchAuthority: { launchToken: 'orca-1663-launch', launchAgent: 'codex' } }
      : {})
  })
  runtime.registerPreAllocatedHandleForPty(PTY_ID, HANDLE)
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
  const run = db.createRun({
    objective: 'ORCA-1663 lead',
    coordinatorHandle: HANDLE,
    coordinatorPaneKey: PANE_KEY
  })
  const sendRunMail = (): void => {
    const message = db.insertMessage({
      from: 'term_member',
      to: `run:${run.id}`,
      subject: 'done',
      type: 'worker_done',
      runId: run.id,
      deliveryContract: 'current_delivery'
    })
    runtime.notifyMessageArrived(`run:${run.id}`, message.type)
  }
  return { runtime, db, records, sendRunMail }
}

async function driveToLiveIdle(runtime: OrcaRuntimeService): Promise<void> {
  await runtime.listTerminals()
  runtime.onPtyData(PTY_ID, '\x1b]0;Codex working\x07', 1)
  runtime.onPtyData(PTY_ID, '\x1b]0;Codex done\x07', 2)
  await Promise.resolve()
}

describe('submit-write log (ORCA-1663)', () => {
  afterEach(() => {
    vi.useRealTimers()
    for (const directory of temporaryDirectories.splice(0)) {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('records a keystroke Enter with its handle and timing, never the typed text', async () => {
    vi.useFakeTimers()
    const { runtime, db, records } = createPane({ agent: true })
    await driveToLiveIdle(runtime)

    runtime.notePersonTerminalInput(PTY_ID, DRAFT)
    vi.advanceTimersByTime(250)
    runtime.notePersonTerminalInput(PTY_ID, '\r')

    expect(records).toEqual([
      {
        at: expect.any(String),
        source: 'keystroke',
        handle: HANDLE,
        form: 'cr',
        length: 1,
        msSinceKeystroke: 250,
        agentBusy: false
      }
    ])
    expect(JSON.stringify(records)).not.toContain('secret')
    db.close()
  })

  it('keeps the source a paired client or preview names', async () => {
    const { runtime, db, records } = createPane({ agent: true })
    await driveToLiveIdle(runtime)

    runtime.notePersonTerminalInput(PTY_ID, '\r', 'remote-client')
    runtime.notePersonTerminalInput(PTY_ID, '\x1b[13u', 'preview')

    expect(records.map(({ source, form }) => [source, form])).toEqual([
      ['remote-client', 'cr'],
      ['preview', 'csi-u-enter']
    ])
    db.close()
  })

  it('records the mail pointer and its Enter', async () => {
    vi.useFakeTimers()
    const { runtime, db, records, sendRunMail } = createPane({ agent: true })
    await driveToLiveIdle(runtime)

    sendRunMail()
    await vi.advanceTimersByTimeAsync(5_000)

    expect(records.map(({ source, form }) => [source, form])).toEqual([
      ['mail-pointer', 'lf'],
      ['mail-pointer', 'cr']
    ])
    db.close()
  })

  it('records terminal.send and agent prompt submits, and not a send the caller records itself', async () => {
    vi.useFakeTimers()
    const { runtime, db, records } = createPane({ agent: true })
    await driveToLiveIdle(runtime)

    const sent = runtime.sendTerminal(HANDLE, { text: 'status', enter: true })
    await vi.advanceTimersByTimeAsync(1_000)
    await sent
    const prompted = runtime.sendTerminalAgentPrompt(HANDLE, 'review the PR')
    await vi.advanceTimersByTimeAsync(5_000)
    await prompted
    await runtime.sendTerminal(HANDLE, { text: '\r' }, { submitSource: null })

    expect(records.map(({ source, form }) => [source, form])).toEqual([
      ['terminal-send', 'cr'],
      ['agent-prompt', 'cr']
    ])
    db.close()
  })

  it('records nothing for writes without a submit byte or in a pane with no agent', async () => {
    const agentPane = createPane({ agent: true })
    await driveToLiveIdle(agentPane.runtime)
    agentPane.runtime.notePersonTerminalInput(PTY_ID, 'typing a word ')
    expect(agentPane.records).toEqual([])
    agentPane.db.close()

    const shellPane = createPane({ agent: false })
    shellPane.runtime.notePersonTerminalInput(PTY_ID, 'ls\r')
    expect(shellPane.records).toEqual([])
    shellPane.db.close()
  })

  it('writes one NDJSON line per record to its file', () => {
    const directory = mkdtempSync(join(tmpdir(), 'orca-1663-log-'))
    temporaryDirectories.push(directory)
    const filePath = join(directory, 'terminal-submit-writes.ndjson')
    const log = createTerminalSubmitWriteLog(filePath)
    const record: TerminalSubmitWriteRecord = {
      at: '2026-12-10T02:18:31.055Z',
      source: 'keystroke',
      handle: HANDLE,
      form: 'cr',
      length: 1,
      msSinceKeystroke: 90,
      agentBusy: true
    }
    log.push(record)
    log.close()

    expect(
      readFileSync(filePath, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    ).toEqual([record])
  })
})
