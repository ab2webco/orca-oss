import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RuntimeClientError } from '../runtime-client'
import {
  fakeClient as fleetClient,
  run,
  stateWith as fleetState
} from './orchestrator-game-fleet-test-fixtures'
import { fakeClient, launch, stateWith } from './orchestrator-game-launch-test-fixtures'

const FAILED_START = {
  runId: 'run_1',
  taskId: 'task_1',
  dispatchId: 'dispatch_1',
  state: 'failed',
  lastError: 'The agent never became ready.',
  effects: [],
  residualResources: []
}

// Why: ORCA-977: `game launch --json` answered ok:true for a member that never started.
describe('orca game launch never reports a member that did not start as a success (ORCA-977)', () => {
  const saved = { ...process.env }
  let output: string[] = []

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
    process.env.ORCA_PANE_KEY = 'tab:leaf'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
    process.exitCode = undefined
  })

  it('fails with the reason and keeps the launch, its Dispatch included, in the error', async () => {
    const { client } = fakeClient(stateWith(), undefined, {
      'orchestration.workerStart': FAILED_START
    })

    const failure = await launch(client).catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(RuntimeClientError)
    expect(failure).toMatchObject({
      code: 'agent_not_started',
      data: expect.objectContaining({ ticket: 'CIN-12', dispatchId: 'dispatch_1', state: 'failed' })
    })
    expect((failure as Error).message).toContain('The agent never became ready.')
    expect(output).toEqual([])
  })

  it('fails a start whose outcome is unknown, since it is not known to run', async () => {
    const { client } = fakeClient(stateWith(), undefined, {
      'orchestration.workerStart': { ...FAILED_START, state: 'outcome_unknown' }
    })

    await expect(launch(client)).rejects.toMatchObject({ code: 'agent_not_started' })
  })

  it('still answers ok for a member queued behind a setup', async () => {
    const { client } = fakeClient(stateWith(), undefined, {
      'orchestration.workerStart': {
        runId: 'run_1',
        taskId: 'task_1',
        state: 'queued',
        setupQueue: { position: 1, waitingOn: 'CIN-3' }
      }
    })

    await launch(client)

    expect(JSON.parse(output.at(-1)!)).toMatchObject({ ok: true, result: { state: 'queued' } })
    expect(process.exitCode).toBeUndefined()
  })

  it('lists a wave ticket whose member did not start under failed, with its reason', async () => {
    const { client } = fleetClient(fleetState(), { 'orchestration.workerStart': FAILED_START })

    await run('game wave', client, [['tickets', 'CIN-3']])

    expect(JSON.parse(output.at(-1)!).result).toMatchObject({
      launched: [],
      failed: [{ ticket: 'CIN-3', error: expect.stringContaining('The agent never became ready.') }]
    })
    expect(process.exitCode).toBe(1)
  })
})
