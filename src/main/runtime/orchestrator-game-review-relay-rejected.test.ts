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

// Why: Orca answers a relayed member's worker_done with a handle-mismatch rejection (ORCA-1504);
// the verdict must not depend on that message, since home settles the task as it imports it.
describe("a remote reviewer's verdict through a rejected worker_done (ORCA-1516)", () => {
  it('reaches the review record although the relayed message is rejected', async () => {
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

    const rejected = reconcileLifecycleMessage(db, db.getMessageById('msg_review_done')!)
    const records = await new GameReviewRecords(tempDir).reportTasks(
      db.listTasks({ runId: run.id, status: 'completed' }),
      (taskId) => db.getDispatchContext(taskId)?.id ?? null
    )
    const message = db.getMessageById('msg_review_done')
    db.close()

    expect(rejected).toMatchObject({ action: 'rejected', code: 'sender_not_assignee' })
    expect(message?.subject).toBe('Rejected worker_done: Review done')
    expect(records).toMatchObject([{ url: REVIEW.url, dispatchId, verdict: 'findings' }])
    expect(gameReviewGateOf(records, { url: REVIEW.url, headSha: REVIEW.headSha })).toBe('findings')
  })
})
