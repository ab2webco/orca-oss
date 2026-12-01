import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../orca-runtime'
import { gameReviewReportOfResult } from '../orchestrator-game-review-records'
import { syncFederatedDispatch } from './federation-sync'
import { SUCCESS_ENVELOPE } from './worker-done-envelope-fixture'

const REVIEW = {
  url: 'https://gitlab.com/group/project/-/merge_requests/12',
  headSha: 'a1b2c3d4e5f6',
  verdict: 'clean',
  counts: { actOn: 0, consider: 1, noted: 0, dismissed: 2 }
}

// Why: a reviewer on a paired host reports through the relay, and home reads the verdict from the settled task.
describe('federated worker_done with a review (ORCA-1515)', () => {
  it("keeps the reviewer's verdict in the home task's result", async () => {
    const workerDone = {
      dispatch_id: 'dispatch_remote',
      direction: 'to_home' as const,
      sequence: 1,
      message_id: 'message_1',
      kind: 'worker_done',
      payload: JSON.stringify({
        subject: 'Review done',
        body: 'Clean at a1b2c3d4e5f6.',
        type: 'worker_done',
        payload: JSON.stringify({
          taskId: 'task_home',
          dispatchId: 'dispatch_remote',
          outcome: 'succeeded',
          envelope: { ...SUCCESS_ENVELOPE, review: REVIEW }
        })
      })
    }
    const federated = {
      environment_id: 'environment_m1',
      environment_name: 'm1',
      peer_fingerprint: 'm1_peer_fingerprint',
      remote_runtime_epoch: 'remote_epoch_1',
      protocol_version: 3,
      to_home_imported_sequence: 0,
      to_home_acknowledged_sequence: 0
    }
    const results: string[] = []
    const runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb({
      getFederatedDispatch: () => federated,
      getDispatchContextById: () => ({ run_id: 'run_home', task_id: 'task_home' }),
      importFederatedRelayItem: ({
        sequence,
        message,
        lifecycle
      }: {
        sequence: number
        message: { to: string; type: string }
        lifecycle: { kind: string; outcome?: string; result?: string }
      }) => {
        if (lifecycle.kind === 'worker_report' && lifecycle.result) {
          results.push(lifecycle.result)
        }
        federated.to_home_imported_sequence = sequence
        return {
          message: { to_handle: message.to, type: message.type },
          duplicate: false,
          lifecycle: { action: 'settled', outcome: lifecycle.outcome }
        }
      },
      recordFederatedHomeAcknowledgment: ({ sequence }: { sequence: number }) => {
        federated.to_home_acknowledged_sequence = sequence
      },
      getWorkerDispatch: () => ({ state: 'ready' }),
      listPendingFederationRelay: () => []
    } as never)
    vi.spyOn(runtime, 'resolveOrchestrationWorkerServer').mockReturnValue({
      peerFingerprint: federated.peer_fingerprint
    } as never)
    vi.spyOn(runtime, 'notifyMessageArrived').mockImplementation(() => {})
    vi.spyOn(runtime, 'shareGameOwnerAnswersWithRemoteMember').mockResolvedValue(undefined)
    let pending = [workerDone]
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockImplementation(
      async (_environmentId, method, params) => {
        if (method === 'orchestration.federationPull') {
          return { runtimeEpoch: 'remote_epoch_1', items: pending }
        }
        if (method === 'orchestration.federationAck') {
          pending = []
          return { acknowledgedThrough: (params as { throughSequence: number }).throughSequence }
        }
        throw new Error(`Unexpected method ${method}`)
      }
    )

    await syncFederatedDispatch(runtime, 'dispatch_remote')

    expect(results).toHaveLength(1)
    expect(gameReviewReportOfResult(results[0]!)).toEqual(REVIEW)
  })
})
