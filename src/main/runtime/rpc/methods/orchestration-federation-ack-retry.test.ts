import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeRpcResponse } from '../../../../shared/runtime-rpc-envelope'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../shared/protocol-version'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import type { OrchestrationEnvironmentTransport } from '../../orchestration/environment-transport'
import { SUCCESS_ENVELOPE } from '../../orchestration/worker-done-envelope-fixture'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATION_METHODS } from './orchestration'
import { createFederationWorkerStartRequest as startRequest } from './orchestration-federation-test-request'
import { configureWorkerRuntime } from './orchestration-federation-worker-runtime-mocks'

// ORCA-1662: an ack re-sent at the same cursor without the settlements it first carried reused
// relay_ack_<dispatch>_<cursor>, so the paired host refused it with request_mismatch on every sync.
describe('federation ack retried at the same cursor', () => {
  let homeDb: OrchestrationDb
  let workerDb: OrchestrationDb
  let homeRuntime: OrcaRuntimeService
  let workerRuntime: OrcaRuntimeService
  let workerDispatcher: RpcDispatcher
  let loseNextAckResponse: boolean
  let dropNextAckRequest: boolean
  let ackRequestIds: string[]

  function startWorkerRuntime(): void {
    workerRuntime = new OrcaRuntimeService()
    workerRuntime.setOrchestrationDb(workerDb)
    configureWorkerRuntime(workerRuntime)
    workerDispatcher = new RpcDispatcher({ runtime: workerRuntime, methods: ORCHESTRATION_METHODS })
  }

  beforeEach(() => {
    homeDb = new OrchestrationDb(':memory:')
    workerDb = new OrchestrationDb(':memory:')
    startWorkerRuntime()
    loseNextAckResponse = false
    dropNextAckRequest = false
    ackRequestIds = []
    const transport: OrchestrationEnvironmentTransport = {
      resolve: () => ({
        environmentId: 'environment_windows',
        name: 'windows',
        peerFingerprint: 'windows_peer_fingerprint'
      }),
      call: async (_selector, method, params, _timeoutMs, envelope) => {
        if (method === 'status.get') {
          return {
            id: 'status',
            ok: true,
            result: workerRuntime.getStatus(),
            _meta: { runtimeId: workerRuntime.getRuntimeId() }
          }
        }
        if (method === 'orchestration.federationAck') {
          ackRequestIds.push(envelope?.orchestrationRequestId ?? '')
          if (dropNextAckRequest) {
            dropNextAckRequest = false
            throw new Error('connection lost before acknowledgment')
          }
        }
        const response = (await workerDispatcher.dispatch({
          id: `remote_${method}`,
          authToken: 'run-home-device-token',
          method,
          params,
          orchestrationContractVersion: envelope?.orchestrationContractVersion,
          orchestrationRequestId: envelope?.orchestrationRequestId,
          orchestrationCapability: envelope?.orchestrationCapability
        })) as RuntimeRpcResponse<unknown>
        if (method === 'orchestration.federationAck' && loseNextAckResponse) {
          loseNextAckResponse = false
          throw new Error('connection lost after acknowledgment')
        }
        return response
      }
    }
    homeRuntime = new OrcaRuntimeService(null, undefined, {
      orchestrationEnvironmentTransport: transport
    })
    homeRuntime.setOrchestrationDb(homeDb)
    vi.spyOn(homeRuntime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_coord' ? 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : null
    )
  })

  afterEach(() => {
    homeRuntime.stopOrchestrationFederationRelay()
    homeDb.close()
    workerDb.close()
  })

  /** Starts a remote member and has it send worker_done, which the next home sync settles. */
  async function memberReportsDone(): Promise<string> {
    const run = homeDb.createRun({
      objective: 'Mac to Windows',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    })
    const task = homeDb.createTask({ spec: 'Audit Windows behavior', runId: run.id })
    const homeDispatcher = new RpcDispatcher({
      runtime: homeRuntime,
      methods: ORCHESTRATION_METHODS
    })
    expect(await homeDispatcher.dispatch(startRequest(task.id))).toMatchObject({ ok: true })
    homeRuntime.stopOrchestrationFederationRelay()
    const dispatchId = homeDb.getDispatchContext(task.id)!.id
    const prompt = vi.mocked(workerRuntime.sendTerminalAgentPrompt).mock.calls[0]?.[1] ?? ''
    const capability = prompt.match(/--dispatch-capability (dcap_[A-Za-z0-9_-]+)/)?.[1]
    expect(capability).toBeTruthy()
    void workerDispatcher.dispatch({
      id: 'rpc_worker_done',
      authToken: 'worker-local-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'worker_done_request',
      orchestrationCapability: capability,
      method: 'orchestration.send',
      params: {
        from: 'term_windows_worker',
        subject: 'Windows audit complete',
        body: 'Audited Windows behavior. Found no blocker. Nothing remains.',
        type: 'worker_done',
        payload: JSON.stringify({
          taskId: task.id,
          dispatchId,
          outcome: 'succeeded',
          envelope: SUCCESS_ENVELOPE
        })
      }
    })
    await vi.waitFor(() =>
      expect(workerDb.listPendingFederationRelay(dispatchId, 'to_home')).toHaveLength(1)
    )
    return dispatchId
  }

  it('acknowledges again after the ack reply is lost, instead of request_mismatch on every sync', async () => {
    const dispatchId = await memberReportsDone()
    loseNextAckResponse = true

    await expect(homeRuntime.syncOrchestrationFederatedDispatch(dispatchId)).rejects.toThrow(
      'connection lost after acknowledgment'
    )
    await expect(
      homeRuntime.syncOrchestrationFederatedDispatch(dispatchId)
    ).resolves.toBeUndefined()
    await expect(
      homeRuntime.syncOrchestrationFederatedDispatch(dispatchId)
    ).resolves.toBeUndefined()

    expect(ackRequestIds).toHaveLength(2)
    expect(new Set(ackRequestIds).size).toBe(2)
    expect(homeDb.getFederatedDispatch(dispatchId)?.to_home_acknowledged_sequence).toBe(1)
  })

  it('acknowledges again after the paired host restarts, instead of request_mismatch on every sync', async () => {
    const dispatchId = await memberReportsDone()
    await homeRuntime.syncOrchestrationFederatedDispatch(dispatchId)
    startWorkerRuntime()

    await expect(
      homeRuntime.syncOrchestrationFederatedDispatch(dispatchId)
    ).resolves.toBeUndefined()
    await expect(
      homeRuntime.syncOrchestrationFederatedDispatch(dispatchId)
    ).resolves.toBeUndefined()

    expect(ackRequestIds).toHaveLength(2)
    expect(homeDb.getFederatedDispatch(dispatchId)).toMatchObject({
      remote_runtime_epoch: workerRuntime.getRuntimeId(),
      to_home_acknowledged_sequence: 1
    })
  })

  it('retries an ack the host never received under the same request id', async () => {
    const dispatchId = await memberReportsDone()
    dropNextAckRequest = true

    await expect(homeRuntime.syncOrchestrationFederatedDispatch(dispatchId)).rejects.toThrow(
      'connection lost before acknowledgment'
    )
    await expect(
      homeRuntime.syncOrchestrationFederatedDispatch(dispatchId)
    ).resolves.toBeUndefined()

    expect(ackRequestIds).toHaveLength(2)
    expect(ackRequestIds[1]).toBe(ackRequestIds[0])
    expect(homeDb.getFederatedDispatch(dispatchId)?.to_home_acknowledged_sequence).toBe(1)
  })
})
