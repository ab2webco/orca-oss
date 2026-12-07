import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getAppPath: () => '/host/app'
  }
}))
vi.mock('../persistence', () => ({
  getCanonicalUserDataPath: () => '/host/user-data'
}))

import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { HostCliPassthroughOptions } from './ssh-remote-cli-host-passthrough'
import { runRemoteOrcaCli } from './ssh-remote-orca-cli'

// Why: a missing CLI entry forces the legacy in-process fallback under test.
const LEGACY_FALLBACK_OPTIONS: HostCliPassthroughOptions = {
  execPath: '/host/electron',
  cliEntryPath: '/host/app/out/cli/index.js',
  userDataPath: '/host/user-data',
  entryExists: () => false
}

const messages = ['msg_newer', 'relay_long', 'msg_older', 'msg_other'].map((id) => ({
  id,
  from_handle: 'dispatch:ctx_remote',
  to_handle: id === 'msg_other' ? 'term_other' : 'run:run_home',
  subject: 'Blocked',
  body: id === 'relay_long' ? 'The whole report.' : 'Other.'
}))

function createRuntime() {
  const db = {
    getMessageById: vi.fn((id: string) => messages.find((m) => m.id === id) ?? null),
    getAllMessagesForHandle: vi.fn((handle: string) =>
      messages.filter((m) => m.to_handle === handle)
    ),
    getInbox: vi.fn(() => messages)
  }
  const runtime = {
    getRuntimeId: () => 'runtime-test',
    getOrchestrationDb: () => db
  } as unknown as OrcaRuntimeService
  return { runtime, db }
}

async function runInbox(runtime: OrcaRuntimeService, argv: string[]) {
  const result = await runRemoteOrcaCli(
    runtime,
    { argv: ['orchestration', 'inbox', ...argv, '--json'], cwd: '/home/alice/repo', env: {} },
    LEGACY_FALLBACK_OPTIONS
  )
  expect(result.exitCode, result.stdout + result.stderr).toBe(0)
  return JSON.parse(result.stdout) as { result: { messages: { id: string }[]; count: number } }
}

// Why (ORCA-1621): the lead watch's readInFull line opens one report with --id over SSH.
describe('SSH legacy fallback: orchestration inbox --id', () => {
  it('returns only the named message, not the whole inbox', async () => {
    const { runtime, db } = createRuntime()

    const payload = await runInbox(runtime, ['--terminal', 'run:run_home', '--id', 'relay_long'])

    expect(payload.result.messages.map((m) => m.id)).toEqual(['relay_long'])
    expect(db.getMessageById).toHaveBeenCalledWith('relay_long')
    expect(db.getAllMessagesForHandle).not.toHaveBeenCalled()
  })

  it('returns no message when the id was sent to another recipient', async () => {
    const { runtime } = createRuntime()

    const payload = await runInbox(runtime, ['--terminal', 'term_other', '--id', 'relay_long'])

    expect(payload.result).toEqual({ messages: [], count: 0 })
  })

  it('still lists the handle window without --id', async () => {
    const { runtime } = createRuntime()

    const payload = await runInbox(runtime, ['--terminal', 'run:run_home'])

    expect(payload.result.count).toBe(3)
  })
})
