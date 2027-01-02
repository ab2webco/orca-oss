import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AgentHookServer, _internals } from './server'
import { buildBody, postHookEvent } from './server.test-fixtures'

vi.mock('../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../telemetry/cohort-classifier', () => ({
  getCohortAtEmit: () => ({ nth_repo_added: 2 })
}))

const SESSION_ID = '4065fe68-5e7a-49c7-ae85-94a24cf8eaf2'
const TASK = 'b5w9qaz5l'
let dir: string
let server: AgentHookServer

beforeEach(() => {
  _internals.resetCachesForTests()
  dir = mkdtempSync(join(tmpdir(), 'orca-killed-task-'))
})

afterEach(() => {
  server?.stop()
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

// Why: Claude Code 2.1.358 fires no hook when the person stops a task from its task manager after
// the turn ended; it only writes this `killed` notice to the transcript (ORCA-1839).
it('reads a member done once its only background task was stopped from Claude’s task manager', async () => {
  const transcriptPath = join(dir, `${SESSION_ID}.jsonl`)
  const outputPath = join(dir, `${TASK}.output`)
  writeFileSync(outputPath, '')
  writeFileSync(
    transcriptPath,
    [
      JSON.stringify({
        type: 'user',
        toolUseResult: { stdout: '', backgroundTaskId: TASK, backgroundOutputPath: outputPath }
      }),
      JSON.stringify({
        type: 'queue-operation',
        operation: 'enqueue',
        content: `<task-notification>\n<task-id>${TASK}</task-id>\n<tool-use-id>toolu_1</tool-use-id>\n\n<status>killed</status>\n<summary>Task "Sleep 7002 seconds in background" was stopped by the user</summary>\n</task-notification>`
      }),
      ''
    ].join('\n')
  )
  vi.useFakeTimers({ toFake: ['setInterval'] })
  server = new AgentHookServer()
  await server.start({ env: 'production' })
  const hook = (payload: Record<string, unknown>) =>
    postHookEvent(
      server,
      buildBody({ session_id: SESSION_ID, transcript_path: transcriptPath, ...payload })
    )
  await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'run it in the background' })
  await hook({
    hook_event_name: 'Stop',
    background_tasks: [{ id: TASK, type: 'shell', status: 'running', command: 'sleep 7002' }]
  })
  expect(server.getStatusSnapshot()[0]).toMatchObject({ state: 'working', backgroundOnly: true })

  vi.advanceTimersByTime(60_000)

  await vi.waitFor(() => expect(server.getStatusSnapshot()[0]?.state).toBe('done'), {
    timeout: 2_000
  })
})
