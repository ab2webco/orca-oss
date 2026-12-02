import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { GameReviewRecords } from './orchestrator-game-review-records'
import { OrchestrationDb } from './orchestration/db'
import { reconcileLifecycleMessage } from './orchestration/lifecycle-reconciliation'
import { SUCCESS_ENVELOPE } from './orchestration/worker-done-envelope-fixture'
import { gameReviewGateOf } from '../../shared/orchestrator-game-review-gate'

const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-game-review-relay-'))
  dirs.push(dir)
  return dir
}

const WORKER_PANE = 'tab_worker:22222222-2222-4222-8222-222222222222'
const REVIEW = {
  url: 'https://github.com/acme/app/pull/1600',
  headSha: 'a1b2c3d4e5f6',
  verdict: 'findings' as const,
  counts: { actOn: 1, consider: 2, noted: 0, dismissed: 1 }
}

/** A reviewer on a paired host, started through the real federated transitions. */
function remoteReviewer(db: OrchestrationDb) {
  const run = db.createRun({
    objective: 'lead',
    coordinatorHandle: 'term_lead',
    coordinatorPaneKey: 'tab_lead:11111111-1111-4111-8111-111111111111'
  })
  const task = db.createTask({ spec: 'review PR 1600', runId: run.id })
  const started = db.createStartingWorkerDispatch({
    taskId: task.id,
    startOptions: { topology: 'current', agent: 'claude' },
    federation: {
      environmentId: 'env_m1',
      environmentName: 'm1',
      peerFingerprint: 'fp_m1',
      protocolVersion: 3
    }
  })
  db.prepareStartingWorkerAuthority({
    dispatchId: started.dispatch.id,
    handle: 'term_remote',
    paneKey: WORKER_PANE,
    processIncarnation: 'runtime:pty:9',
    worktreeId: 'repo::worktree',
    setupState: 'not_applicable',
    effects: [],
    terminalOwnership: 'created'
  })
  db.reconcileFederatedWorkerStart({
    dispatchId: started.dispatch.id,
    state: 'ready',
    stage: 'remote_input_accepted'
  })
  return { run, task, dispatchId: started.dispatch.id }
}

// Why: home settles a relayed member's report as it imports it; a later read of that message once
// rewrote it as a handle-mismatch rejection (ORCA-1540), and the verdict must not hang on it (ORCA-1516).
describe("a remote reviewer's verdict through a relayed worker_done (ORCA-1516)", () => {
  it('reaches the review record and the relayed report reads as completed', async () => {
    const db = new OrchestrationDb(':memory:')
    const { run, task, dispatchId } = remoteReviewer(db)
    const envelope = { ...SUCCESS_ENVELOPE, review: REVIEW }
    db.importFederatedRelayItem({
      dispatchId,
      sequence: 1,
      message: {
        id: 'msg_review_done',
        runId: run.id,
        from: `dispatch:${dispatchId}`,
        to: `run:${run.id}`,
        subject: 'Review done',
        body: 'One act-on finding.',
        type: 'worker_done',
        priority: 'normal',
        payload: JSON.stringify({ taskId: task.id, dispatchId, outcome: 'succeeded', envelope })
      },
      lifecycle: {
        kind: 'worker_report',
        taskId: task.id,
        outcome: 'succeeded',
        result: JSON.stringify({ provenance: 'worker_report', outcome: 'succeeded', envelope })
      }
    })

    const reconciled = reconcileLifecycleMessage(db, db.getMessageById('msg_review_done')!)
    const records = await new GameReviewRecords(tempDir).reportTasks(
      db.listTasks({ runId: run.id, status: 'completed' }),
      (taskId) => db.getDispatchContext(taskId)?.id ?? null
    )
    const message = db.getMessageById('msg_review_done')
    db.close()

    expect(reconciled).toMatchObject({ action: 'completed', taskId: task.id, dispatchId })
    expect(message?.subject).toBe('Review done')
    expect(records).toMatchObject([{ url: REVIEW.url, dispatchId, verdict: 'findings' }])
    expect(gameReviewGateOf(records, { url: REVIEW.url, headSha: REVIEW.headSha })).toBe('findings')
  })
})
