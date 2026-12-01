import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { GameReviewRecords } from './orchestrator-game-review-records'
import { OrchestrationDb } from './orchestration/db'
import { SUCCESS_ENVELOPE } from './orchestration/worker-done-envelope-fixture'

const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-game-review-gate-'))
  dirs.push(dir)
  return dir
}

const BRANCH = 'fabolivark/orca-1515'
const LEAD_PANE = 'tab_lead:11111111-1111-4111-8111-111111111111'
const URL = 'https://github.com/acme/app/pull/1600'
const HEAD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
const REVIEW = {
  url: URL,
  headSha: HEAD,
  verdict: 'findings' as const,
  counts: { actOn: 2, consider: 0, noted: 1, dismissed: 0 }
}

function leadHost(headSha: string) {
  const runtime = new OrcaRuntimeService(null)
  const path = tempDir()
  const worktree = { id: `repo-app::${path}`, repoId: 'repo-app', path, branch: BRANCH }
  vi.spyOn(
    runtime as unknown as { getResolvedWorktreeMap: () => Promise<unknown> },
    'getResolvedWorktreeMap'
  ).mockResolvedValue(new Map([[worktree.id, worktree]]))
  vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
    worktrees: [{ worktreeId: worktree.id, branch: BRANCH, agents: [] }]
  } as never)
  vi.spyOn(
    runtime as unknown as { resolveRepoSelector: () => Promise<unknown> },
    'resolveRepoSelector'
  ).mockResolvedValue({ id: 'repo-app', path } as never)
  vi.spyOn(runtime, 'getHostedReviewForBranch').mockResolvedValue({
    provider: 'github',
    number: 1600,
    title: 'Review gate P3',
    url: URL,
    state: 'open',
    status: 'success',
    updatedAt: '2026-12-01T10:00:00Z',
    mergeable: 'MERGEABLE',
    headSha
  } as never)
  const records = new GameReviewRecords(tempDir)
  Object.assign(runtime, { gameReviewRecords: records })
  return { runtime, records, worktreeId: worktree.id }
}

describe("a lead's game state shows the reviewer's gate on its PR (ORCA-1515)", () => {
  it('reads running, then none once a new head lands', async () => {
    const started = leadHost(HEAD)
    await started.records.start({ url: URL, headSha: HEAD, dispatchId: 'ctx_reviewer' })
    const state = await started.runtime.getOrchestratorGameState({
      worktreeId: started.worktreeId
    })
    expect(state.review).toMatchObject({ headSha: HEAD, gate: 'running' })

    const pushed = leadHost('ffffeeee5f60718293a4b5c6d7e8f9012345678')
    await pushed.records.start({ url: URL, headSha: HEAD, dispatchId: 'ctx_reviewer' })
    const after = await pushed.runtime.getOrchestratorGameState({ worktreeId: pushed.worktreeId })
    expect(after.review?.gate).toBe('none')
  })

  it("takes the verdict from a reviewer's worker_done settled in the lead's Run", async () => {
    const { runtime, worktreeId } = leadHost(HEAD)
    const db = new OrchestrationDb(':memory:')
    const run = db.createRun({
      objective: 'lead',
      coordinatorHandle: 'term_lead',
      coordinatorPaneKey: LEAD_PANE
    })
    const task = db.createTask({ spec: 'review PR 1600', runId: run.id })
    const dispatch = db.createDispatchContext(task.id, 'term_reviewer')
    db.settleWorkerReport({
      taskId: task.id,
      dispatchId: dispatch.id,
      outcome: 'succeeded',
      result: JSON.stringify({ envelope: { ...SUCCESS_ENVELOPE, review: REVIEW } })
    })
    runtime.setOrchestrationDb(db)

    const state = await runtime.getOrchestratorGameState({ worktreeId, paneKey: LEAD_PANE })
    db.close()

    expect(state.role).toBe('lead')
    expect(state.review?.gate).toBe('findings')
  })

  it('reads running while the reviewer dispatch is live, and none once it failed without a verdict', async () => {
    const { runtime, records, worktreeId } = leadHost(HEAD)
    const db = new OrchestrationDb(':memory:')
    const run = db.createRun({
      objective: 'lead',
      coordinatorHandle: 'term_lead',
      coordinatorPaneKey: LEAD_PANE
    })
    const task = db.createTask({ spec: 'review PR 1600', runId: run.id })
    const dispatch = db.createDispatchContext(task.id, 'term_reviewer')
    await records.start({ url: URL, headSha: HEAD, dispatchId: dispatch.id })
    runtime.setOrchestrationDb(db)
    const live = await runtime.getOrchestratorGameState({ worktreeId, paneKey: LEAD_PANE })

    db.settleWorkerReport({
      taskId: task.id,
      dispatchId: dispatch.id,
      outcome: 'failed',
      result: JSON.stringify({ envelope: { status: 'blocked', summary: 'No access.' } })
    })
    const ended = await runtime.getOrchestratorGameState({ worktreeId, paneKey: LEAD_PANE })
    db.close()

    expect(live.review?.gate).toBe('running')
    expect(ended.review?.gate).toBe('none')
  })
})
