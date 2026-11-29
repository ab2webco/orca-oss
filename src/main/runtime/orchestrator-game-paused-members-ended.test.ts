import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null), getAllWindows: vi.fn(() => []) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => userData.dir) }
}))

import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'
import type { GameMemberSessionPatch } from '../../shared/orchestrator-game-member-sessions'

const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const lead = {
  worktreeId: 'wt-lead',
  repoId: 'repo-1',
  branch: 'main',
  displayName: 'lead',
  agents: [
    {
      paneKey: 'tab-1:lead',
      parentPaneKey: null,
      state: 'working' as const,
      agentType: 'claude',
      prompt: '',
      taskTitle: null,
      displayName: null,
      lastAssistantMessage: null,
      toolName: null,
      toolInput: null,
      interrupted: false,
      stateStartedAt: 0,
      updatedAt: 0
    }
  ]
}

let db: OrchestrationDb
afterEach(() => db?.close())

// Why the casts: the store and worktree map are private, and real ones need a repo on disk.
function runtimeWithDb(): OrcaRuntimeService {
  userData.dir = mkdtempSync(join(tmpdir(), 'orca-paused-ended-'))
  dirs.push(userData.dir)
  const runtime = new OrcaRuntimeService(null)
  vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
    worktrees: [lead]
  } as never)
  const internals = runtime as unknown as {
    getResolvedWorktreeMap: () => Promise<Map<string, unknown>>
  }
  vi.spyOn(internals, 'getResolvedWorktreeMap').mockResolvedValue(
    new Map([['wt-lead', { id: 'wt-lead', repoId: 'repo-1', path: userData.dir, branch: 'main' }]])
  )
  db = new OrchestrationDb(':memory:')
  runtime.setOrchestrationDb(db)
  return runtime
}

const record = (runtime: OrcaRuntimeService, patch: GameMemberSessionPatch): Promise<void> =>
  (
    runtime as unknown as {
      gamePausedMembers: {
        record: (key: string, patch: GameMemberSessionPatch) => Promise<void>
      }
    }
  ).gamePausedMembers.record('repo:repo-1', patch)

const pausedTickets = async (runtime: OrcaRuntimeService): Promise<string[]> =>
  (
    (
      await runtime.getOrchestratorGameState({
        worktreeId: 'wt-lead',
        paneKey: 'tab-1:lead'
      })
    ).pausedMembers ?? []
  ).map((one) => one.ticket)

// Why (ORCA-1483): a record with no worktree and no dispatch left to run it stayed paused forever.
describe('a saved member with no worktree, through the runtime', () => {
  it('retires one whose dispatch failed, and one whose task is gone', async () => {
    const runtime = runtimeWithDb()
    const runId = db.createRun({
      objective: 'game',
      coordinatorHandle: 'term_lead',
      coordinatorPaneKey: 'tab-1:lead'
    }).id
    const failed = db.createTask({ spec: 'ORCA-1', runId })
    const ctx = db.createDispatchContext(failed.id, 'term_gone')
    db.failDispatch(ctx.id, 'setup failed')
    await record(runtime, {
      ticket: 'ORCA-1',
      runId,
      taskId: failed.id,
      dispatchId: ctx.id
    })
    await record(runtime, { ticket: 'ORCA-2', runId, taskId: 'task_deleted' })

    expect(await pausedTickets(runtime)).toEqual([])
    expect(await pausedTickets(runtime)).toEqual([])
  })

  it('keeps a launch in flight and one whose dispatch is still live', async () => {
    const runtime = runtimeWithDb()
    const runId = db.createRun({
      objective: 'game',
      coordinatorHandle: 'term_lead',
      coordinatorPaneKey: 'tab-1:lead'
    }).id
    const launching = db.createTask({ spec: 'ORCA-3', runId })
    const live = db.createTask({ spec: 'ORCA-4', runId })
    const ctx = db.createDispatchContext(live.id, 'term_live')
    await record(runtime, { ticket: 'ORCA-3', runId, taskId: launching.id })
    await record(runtime, {
      ticket: 'ORCA-4',
      runId,
      taskId: live.id,
      dispatchId: ctx.id
    })

    expect(await pausedTickets(runtime)).toEqual(['ORCA-3', 'ORCA-4'])
  })
})
