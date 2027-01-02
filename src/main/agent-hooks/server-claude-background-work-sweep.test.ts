import { spawn, type ChildProcess } from 'node:child_process'
import { appendFileSync, closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentHookServer, _internals } from './server'
import { buildBody, PANE, postHookEvent } from './server.test-fixtures'
import {
  claudeTaskShellLivenessOfHost,
  type ClaudeTaskShellLiveness
} from './claude-background-work-reconcile'

vi.mock('../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../telemetry/cohort-classifier', () => ({
  getCohortAtEmit: () => ({ nth_repo_added: 2 })
}))

const SESSION_ID = '4065fe68-5e7a-49c7-ae85-94a24cf8eaf2'
const TASK = 'bio5sbnz3'
let dir: string
let transcriptPath: string
let outputPath: string
let server: AgentHookServer

// Transcript lines as Claude Code 2.1.358 wrote them, reduced to the fields the sweep reads.
const startedLine = (id: string, path: string) =>
  JSON.stringify({
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', content: `running ${id}` }] },
    toolUseResult: { stdout: '', backgroundTaskId: id, backgroundOutputPath: path }
  })
const killedLine = (id: string) =>
  JSON.stringify({
    type: 'queue-operation',
    operation: 'enqueue',
    content: `<task-notification>\n<task-id>${id}</task-id>\n<tool-use-id>toolu_1</tool-use-id>\n\n<status>killed</status>\n<summary>Task "sleep" was stopped by the user</summary>\n</task-notification>`
  })

const hook = (payload: Record<string, unknown>) =>
  postHookEvent(
    server,
    buildBody({ session_id: SESSION_ID, transcript_path: transcriptPath, ...payload })
  )

async function memberWaitingOnOneShell(): Promise<void> {
  await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'run it in the background' })
  await hook({
    hook_event_name: 'Stop',
    background_tasks: [{ id: TASK, type: 'shell', status: 'running', command: 'sleep 7001' }]
  })
  expect(server.getStatusSnapshot()[0]).toMatchObject({ state: 'working', backgroundOnly: true })
}

const stateNow = () => server.getStatusSnapshot()[0]?.state
const alive =
  (value: boolean | null): ClaudeTaskShellLiveness =>
  async () =>
    value

beforeEach(async () => {
  _internals.resetCachesForTests()
  dir = mkdtempSync(join(tmpdir(), 'orca-bg-sweep-'))
  transcriptPath = join(dir, `${SESSION_ID}.jsonl`)
  outputPath = join(dir, `${TASK}.output`)
  writeFileSync(outputPath, '')
  writeFileSync(transcriptPath, `${startedLine(TASK, outputPath)}\n`)
  server = new AgentHookServer()
  await server.start({ env: 'production' })
})

afterEach(() => {
  server.stop()
  rmSync(dir, { recursive: true, force: true })
})

// Why: a task stopped while the turn is over fires no hook, so only the host can see it end (ORCA-1839).
describe('AgentHookServer background work sweep', () => {
  it('ends the turn of a member whose task Claude recorded killed, with no hook', async () => {
    await memberWaitingOnOneShell()
    appendFileSync(transcriptPath, `${killedLine(TASK)}\n`)

    await expect(server.claudeBackgroundWorkSweep.sweep(alive(null))).resolves.toBe(1)
    expect(stateNow()).toBe('done')
    expect(server.getStatusSnapshot()[0]?.backgroundOnly).toBeUndefined()
  })

  it('ends the turn once no process holds the task shell, even with no recorded end', async () => {
    await memberWaitingOnOneShell()

    await expect(server.claudeBackgroundWorkSweep.sweep(alive(false))).resolves.toBe(1)
    expect(stateNow()).toBe('done')
  })

  it('keeps a member working while its background shell is alive', async () => {
    await memberWaitingOnOneShell()

    await expect(server.claudeBackgroundWorkSweep.sweep(alive(true))).resolves.toBe(0)
    expect(stateNow()).toBe('working')
  })

  it('keeps a member working when this host cannot tell whether the shell lives', async () => {
    await memberWaitingOnOneShell()

    await expect(server.claudeBackgroundWorkSweep.sweep(alive(null))).resolves.toBe(0)
    expect(stateNow()).toBe('working')
  })

  it('keeps a member working when the transcript never named the task output', async () => {
    writeFileSync(transcriptPath, '')
    await memberWaitingOnOneShell()

    await expect(server.claudeBackgroundWorkSweep.sweep(alive(false))).resolves.toBe(0)
    expect(stateNow()).toBe('working')
  })

  it('counts a later Stop that still lists the ended task as the end of the turn', async () => {
    await memberWaitingOnOneShell()
    await server.claudeBackgroundWorkSweep.sweep(alive(false))
    await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'continue' })
    await hook({
      hook_event_name: 'Stop',
      background_tasks: [{ id: TASK, type: 'shell', status: 'running', command: 'sleep 7001' }]
    })

    expect(stateNow()).toBe('done')
  })

  it('leaves a pane on another host to that host', async () => {
    server.ingestRemote(
      {
        paneKey: PANE,
        tabId: 'tab-1',
        worktreeId: 'wt-1',
        claudeRunningNonAgentTask: true,
        payload: { state: 'working', agentType: 'claude', backgroundOnly: true }
      },
      'conn-1'
    )

    await expect(server.claudeBackgroundWorkSweep.sweep(alive(false))).resolves.toBe(0)
    expect(stateNow()).toBe('working')
  })
})

describe.skipIf(process.platform === 'win32')('host shell liveness', () => {
  let child: ChildProcess | null = null
  afterEach(() => {
    child?.kill('SIGKILL')
    child = null
  })

  it('reads a shell that holds the task output open as alive, and gone once it exits', async () => {
    const fd = openSync(outputPath, 'a')
    child = spawn('sleep', ['30'], { stdio: ['ignore', fd, fd] })
    await new Promise((resolve) => child?.once('spawn', resolve))
    // Why: only the shell may hold the file, as with Claude's own task shells.
    closeSync(fd)

    await expect(claudeTaskShellLivenessOfHost(outputPath)).resolves.toBe(true)
    const exited = new Promise((resolve) => child?.once('exit', resolve))
    child.kill('SIGKILL')
    await exited
    await expect(claudeTaskShellLivenessOfHost(outputPath)).resolves.toBe(false)
  })
})
