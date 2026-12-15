import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const userData = vi.hoisted(() => ({ dir: '' }))
vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null), getAllWindows: vi.fn(() => []) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  app: { getPath: vi.fn(() => userData.dir) }
}))
// Why: a lead read otherwise waits up to 2 s on a real `gh api rate_limit` before it lists members.
vi.mock('./orchestrator-game-github-budget', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readGameGitHubBudget: vi.fn(async () => null)
}))

import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'

// Why a folder per test: the lead's saved members live in it, one file per project.
beforeEach(() => {
  userData.dir = mkdtempSync(join(tmpdir(), 'orca-paired-record-'))
})
afterEach(() => rmSync(userData.dir, { recursive: true, force: true }))

const leadWorktree = {
  worktreeId: 'repo-lead::/lead',
  repoId: 'repo-lead',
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

// Why the casts: these lookups are private, and real ones need live PTYs and hook events.
function leadRuntime(db: OrchestrationDb): OrcaRuntimeService {
  const runtime = new OrcaRuntimeService(null)
  vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({ worktrees: [leadWorktree] } as never)
  const internals = runtime as unknown as {
    getResolvedWorktreeMap: () => Promise<Map<string, unknown>>
  }
  vi.spyOn(internals, 'getResolvedWorktreeMap').mockResolvedValue(
    new Map([
      [
        'repo-lead::/lead',
        { id: 'repo-lead::/lead', repoId: 'repo-lead', path: userData.dir, branch: 'main' }
      ]
    ])
  )
  runtime.setOrchestrationDb(db)
  return runtime
}

type Launch = { taskId: string; dispatchId: string; worktreeId: string }

const lead = { worktreeId: 'repo-lead::/lead' }

// As `orca game launch --on m1` does it: the dispatch, then a record before and after the start.
async function launchOnM1(
  runtime: OrcaRuntimeService,
  db: OrchestrationDb,
  runId: string,
  ticket: string,
  name: string
): Promise<Launch> {
  const task = db.createTask({ spec: ticket, taskTitle: `${name} · ${ticket}`, runId })
  await runtime.recordGameMember({
    ...lead,
    member: { ticket, name: `${name} · ${ticket}`, runId, taskId: task.id, lastState: 'launching' }
  })
  const started = db.createStartingWorkerDispatch({
    taskId: task.id,
    startOptions: { on: 'env_m1', serverName: 'm1' },
    federation: {
      environmentId: 'env_m1',
      environmentName: 'm1',
      peerFingerprint: 'fp_m1',
      protocolVersion: 1
    }
  })
  // Why another repo id: m1 keys its own clone by its own id, which the lead's host never holds.
  const worktreeId = `repo-m1::/Users/me/${ticket.toLowerCase()}`
  db.updateFederatedDispatchResources({
    dispatchId: started.dispatch.id,
    remoteRuntimeEpoch: 'epoch_m1',
    worktreeId,
    terminalHandle: `term_${ticket}`
  })
  await runtime.recordGameMember({
    ...lead,
    member: { ticket, dispatchId: started.dispatch.id, worktreeId, lastState: 'ready' }
  })
  return { taskId: task.id, dispatchId: started.dispatch.id, worktreeId }
}

const knows = async (runtime: OrcaRuntimeService, ticket: string): Promise<boolean> =>
  (await runtime.gameEffortPlan({ ...lead, ticket })).known

const newRun = (db: OrchestrationDb): string =>
  db.createRun({
    objective: 'game',
    coordinatorHandle: 'term_lead',
    coordinatorPaneKey: 'tab-1:lead'
  }).id

describe('a member on a paired host keeps its saved record while it runs (ORCA-1759)', () => {
  it('keeps a member launched on m1 while a slower state read of the lead was under way', async () => {
    const db = new OrchestrationDb(':memory:')
    let answerM1 = (): void => {}
    let reading: ReturnType<OrcaRuntimeService['getOrchestratorGameState']> | null = null
    try {
      const runId = newRun(db)
      const runtime = leadRuntime(db)
      await launchOnM1(runtime, db, runId, 'ORCA-1755', 'Biscuit')
      const m1Answers = new Promise<void>((resolve) => {
        answerM1 = resolve
      })
      const asked = vi.fn()
      vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockImplementation(async () => {
        asked()
        await m1Answers
        return { terminal: { branch: 'fabolivark/orca-1755', title: null, liveness: 'running' } }
      })
      // The lead's poll lists ORCA-1755 and waits on m1 before it notes its members.
      reading = runtime.getOrchestratorGameState({ ...lead, paneKey: 'tab-1:lead' })
      // Why a bound past vi.waitFor's 1 s: a process's first read loads its game sources cold.
      await vi.waitFor(() => expect(asked).toHaveBeenCalled(), { timeout: 15_000 })
      await launchOnM1(runtime, db, runId, 'ORCA-1758', 'Pip')
      expect(await knows(runtime, 'ORCA-1758')).toBe(true)

      answerM1()
      const state = await reading

      expect(state.agents.filter((one) => one.remote).map((one) => one.displayName)).toEqual([
        'Biscuit · ORCA-1755'
      ])
      expect(await knows(runtime, 'ORCA-1758')).toBe(true)
      expect(await knows(runtime, 'ORCA-1755')).toBe(true)
      // Why: it runs on m1, so the read that missed it must not offer to resume it either.
      expect(state.pausedMembers).toEqual([])
      expect(state.unlistedMembers).toBeUndefined()
    } finally {
      // Why: a read left waiting on m1 would touch the closed database after the test.
      answerM1()
      await reading?.catch(() => null)
      db.close()
    }
  })

  it('still frees the record once its home settles the member as gone from m1', async () => {
    const db = new OrchestrationDb(':memory:')
    try {
      const runId = newRun(db)
      const runtime = leadRuntime(db)
      const launched = await launchOnM1(runtime, db, runId, 'ORCA-1757', 'Bramble')
      db.settleGoneFederatedWorker(launched.dispatchId)

      const state = await runtime.getOrchestratorGameState({ ...lead, paneKey: 'tab-1:lead' })

      expect(state.agents.filter((one) => one.remote)).toEqual([])
      expect(await knows(runtime, 'ORCA-1757')).toBe(false)
    } finally {
      db.close()
    }
  })
})
