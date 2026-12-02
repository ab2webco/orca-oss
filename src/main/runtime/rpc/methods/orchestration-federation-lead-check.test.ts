import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../shared/protocol-version'
import type { RuntimeRpcResponse } from '../../../../shared/runtime-rpc-envelope'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import type { OrchestrationEnvironmentTransport } from '../../orchestration/environment-transport'
import { SUCCESS_ENVELOPE } from '../../orchestration/worker-done-envelope-fixture'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATION_METHODS } from './orchestration'
import { createFederationWorkerStartRequest as startRequest } from './orchestration-federation-test-request'
import { configureWorkerRuntime } from './orchestration-federation-worker-runtime-mocks'

type CheckedMessage = { type: string; subject: string; body: string; payload: string | null }

// Why: the lead's check re-judged a paired-host member's settled report against a local pane the
// home Dispatch never had, so it read 'Rejected worker_done' for a completed Dispatch (ORCA-1540).
describe("the lead's check of a paired-host member's lifecycle mail", () => {
  let homeDb: OrchestrationDb
  let workerDb: OrchestrationDb
  let homeRuntime: OrcaRuntimeService
  let workerRuntime: OrcaRuntimeService
  let homeDispatcher: RpcDispatcher
  let workerDispatcher: RpcDispatcher

  beforeEach(() => {
    homeDb = new OrchestrationDb(':memory:')
    workerDb = new OrchestrationDb(':memory:')
    workerRuntime = new OrcaRuntimeService()
    workerRuntime.setOrchestrationDb(workerDb)
    configureWorkerRuntime(workerRuntime)
    workerDispatcher = new RpcDispatcher({ runtime: workerRuntime, methods: ORCHESTRATION_METHODS })
    const transport: OrchestrationEnvironmentTransport = {
      resolve: () => ({
        environmentId: 'environment_m1',
        name: 'm1',
        peerFingerprint: 'm1_peer_fingerprint'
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
        return (await workerDispatcher.dispatch({
          id: `remote_${method}`,
          authToken: 'run-home-device-token',
          method,
          params,
          orchestrationContractVersion: envelope?.orchestrationContractVersion,
          orchestrationRequestId: envelope?.orchestrationRequestId,
          orchestrationCapability: envelope?.orchestrationCapability
        })) as RuntimeRpcResponse<unknown>
      }
    }
    homeRuntime = new OrcaRuntimeService(null, undefined, {
      orchestrationEnvironmentTransport: transport
    })
    homeRuntime.setOrchestrationDb(homeDb)
    homeDispatcher = new RpcDispatcher({ runtime: homeRuntime, methods: ORCHESTRATION_METHODS })
    vi.spyOn(homeRuntime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_coord' ? 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : null
    )
  })

  afterEach(() => {
    homeRuntime.stopOrchestrationFederationRelay()
    homeDb.close()
    workerDb.close()
    vi.restoreAllMocks()
  })

  async function startRemoteMember() {
    const run = homeDb.createRun({
      objective: 'Members on m1',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    })
    const task = homeDb.createTask({ spec: 'Fix the handle mismatch', runId: run.id })
    expect((await homeDispatcher.dispatch(startRequest(task.id))).ok).toBe(true)
    const prompt = vi.mocked(workerRuntime.sendTerminalAgentPrompt).mock.calls[0]?.[1] ?? ''
    const capability = prompt.match(/--dispatch-capability (dcap_[A-Za-z0-9_-]+)/)?.[1]
    return { task, dispatch: homeDb.getDispatchContext(task.id)!, capability }
  }

  async function memberSends(
    capability: string | undefined,
    params: { subject: string; body?: string; type: string; payload: string }
  ) {
    return workerDispatcher.dispatch({
      id: `rpc_${params.type}`,
      authToken: 'worker-local-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: `${params.type}_request`,
      orchestrationCapability: capability,
      method: 'orchestration.send',
      params: { from: 'term_windows_worker', ...params }
    })
  }

  // Why the run address: the lead brief's report wait names it, and it reads the Run with no pane.
  async function leadChecks(runId: string): Promise<CheckedMessage[]> {
    const checked = (await homeDispatcher.dispatch({
      id: 'rpc_lead_check',
      authToken: 'home-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      method: 'orchestration.check',
      params: { terminal: `run:${runId}` }
    })) as RuntimeRpcResponse<{ messages: CheckedMessage[] }>
    expect(checked.ok).toBe(true)
    return checked.ok ? checked.result.messages : []
  }

  it('reads a settled worker_done as the report it is, not a handle-mismatch rejection', async () => {
    const { task, dispatch, capability } = await startRemoteMember()
    const sent = await memberSends(capability, {
      subject: 'ORCA-1540 done',
      body: 'Fixed the check. Found the re-judged import. Nothing remains.',
      type: 'worker_done',
      payload: JSON.stringify({
        taskId: task.id,
        dispatchId: dispatch.id,
        outcome: 'succeeded',
        envelope: SUCCESS_ENVELOPE
      })
    })
    expect(sent).toMatchObject({ ok: true, result: { lifecycle: { action: 'completed' } } })

    const [report] = await leadChecks(task.run_id)

    expect(report).toMatchObject({
      type: 'worker_done',
      subject: 'ORCA-1540 done',
      body: 'Fixed the check. Found the re-judged import. Nothing remains.'
    })
    expect(report.payload).not.toContain('_orcaLifecycleRejection')
    expect(homeDb.getTask(task.id)?.status).toBe('completed')
  })

  it('leaves a relayed heartbeat unrejected for the Dispatch it beat for', async () => {
    const { task, dispatch, capability } = await startRemoteMember()
    expect(
      await memberSends(capability, {
        subject: 'alive',
        type: 'heartbeat',
        payload: JSON.stringify({ taskId: task.id, dispatchId: dispatch.id, phase: 'starting' })
      })
    ).toMatchObject({ ok: true })
    await homeRuntime.syncOrchestrationFederation()

    await leadChecks(task.run_id)

    const beat = homeDb.getRunMailboxHistory(task.run_id, 10).find((m) => m.id.startsWith('relay_'))
    expect(beat).toMatchObject({ type: 'heartbeat', subject: 'alive' })
    expect(beat?.payload).not.toContain('_orcaLifecycleRejection')
  })

  // Why (ORCA-1504 finding 8): a report the import refuses must still carry the member's words.
  it("hands the lead a refused report with its reason and the member's text", async () => {
    const { task, dispatch } = await startRemoteMember()
    homeDb.importFederatedRelayItem({
      dispatchId: dispatch.id,
      sequence: 1,
      message: {
        id: 'relay_refused_report',
        runId: task.run_id,
        from: `dispatch:${dispatch.id}`,
        to: `run:${task.run_id}`,
        subject: 'ORCA-1540 done',
        body: 'PR #1 is green and clean.',
        type: 'worker_done',
        priority: 'normal',
        payload: JSON.stringify({ taskId: 'task_other', dispatchId: dispatch.id })
      },
      lifecycle: { kind: 'rejected', code: 'task_dispatch_mismatch', reason: 'Wrong task.' }
    })

    const [report] = await leadChecks(task.run_id)

    expect(report.subject).toBe('Rejected worker_done: ORCA-1540 done')
    expect(report.body).toContain('Wrong task.')
    expect(report.body).toContain('PR #1 is green and clean.')
    expect(homeDb.getTask(task.id)?.status).toBe('dispatched')
  })
})
