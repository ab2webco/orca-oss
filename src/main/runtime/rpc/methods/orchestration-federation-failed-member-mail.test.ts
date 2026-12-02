import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeRpcResponse } from '../../../../shared/runtime-rpc-envelope'
import {
  ORCHESTRATION_CONTRACT_VERSION,
  ORCHESTRATION_FEDERATION_FAILED_MEMBER_MAIL_RUNTIME_CAPABILITY
} from '../../../../shared/protocol-version'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import type { OrchestrationEnvironmentTransport } from '../../orchestration/environment-transport'
import { FAILED_ENVELOPE } from '../../orchestration/worker-done-envelope-fixture'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATION_METHODS } from './orchestration'
import { createFederationWorkerStartRequest as startRequest } from './orchestration-federation-test-request'
import { configureWorkerRuntime } from './orchestration-federation-worker-runtime-mocks'

const RUN_HOME = 'Run home (relayed by Orca Lab)'
const REPORT = 'ORCA-1386: the m1 rerun failed again at spec:72.'

type Member = {
  runId: string
  taskId: string
  dispatchId: string
  capability: string
}

// ORCA-1345 (11-30, Biscuit on m1): after a worker_done with outcome failed, the lead sent the
// member back to rerun, and its report was refused with "print it in this terminal".
describe('remote member mail to its Run home after a failed worker_done', () => {
  let homeDb: OrchestrationDb
  let workerDb: OrchestrationDb
  let homeRuntime: OrcaRuntimeService
  let workerRuntime: OrcaRuntimeService
  let homeDispatcher: RpcDispatcher
  let workerDispatcher: RpcDispatcher
  let workerCapabilities: string[]
  let requests = 0

  beforeEach(() => {
    homeDb = new OrchestrationDb(':memory:')
    workerDb = new OrchestrationDb(':memory:')
    workerRuntime = new OrcaRuntimeService()
    workerRuntime.setOrchestrationDb(workerDb)
    workerDispatcher = new RpcDispatcher({
      runtime: workerRuntime,
      methods: ORCHESTRATION_METHODS
    })
    workerCapabilities = [...(workerRuntime.getStatus().capabilities ?? [])]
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
            result: {
              ...workerRuntime.getStatus(),
              capabilities: workerCapabilities
            },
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
    homeDispatcher = new RpcDispatcher({
      runtime: homeRuntime,
      methods: ORCHESTRATION_METHODS
    })
    vi.spyOn(homeRuntime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_coord' ? 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : null
    )
    configureWorkerRuntime(workerRuntime)
  })

  afterEach(() => {
    homeRuntime.stopOrchestrationFederationRelay()
    homeDb.close()
    workerDb.close()
  })

  function workerCall(method: string, params: Record<string, unknown>, capability?: string) {
    requests += 1
    return workerDispatcher.dispatch({
      id: `rpc_member_${requests}`,
      authToken: 'worker-local-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: `member_request_${requests}`,
      orchestrationCapability: capability,
      method,
      params: { from: 'term_windows_worker', ...params }
    }) as Promise<RuntimeRpcResponse<unknown>>
  }

  function report(capability: string | undefined, params: Record<string, unknown> = {}) {
    return workerCall(
      'orchestration.send',
      {
        to: RUN_HOME,
        type: 'escalation',
        subject: 'report',
        body: REPORT,
        ...params
      },
      capability
    )
  }

  async function failedMember(): Promise<Member> {
    const run = homeDb.createRun({
      objective: 'Real-WebGL run on m1',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    })
    const task = homeDb.createTask({
      spec: 'Run the scene E2E on m1',
      runId: run.id
    })
    expect(await homeDispatcher.dispatch(startRequest(task.id))).toMatchObject({
      ok: true
    })
    homeRuntime.stopOrchestrationFederationRelay()
    const dispatchId = homeDb.getDispatchContext(task.id)!.id
    const prompt = vi.mocked(workerRuntime.sendTerminalAgentPrompt).mock.calls[0]?.[1] ?? ''
    const capability = prompt.match(/--dispatch-capability (dcap_[A-Za-z0-9_-]+)/)?.[1] as string
    const sent = workerCall(
      'orchestration.send',
      {
        subject: 'Failed',
        body: 'Both runs failed with no steward line.',
        type: 'worker_done',
        payload: JSON.stringify({
          taskId: task.id,
          dispatchId,
          outcome: 'failed',
          envelope: FAILED_ENVELOPE
        })
      },
      capability
    )
    await vi.waitFor(() =>
      expect(workerDb.listPendingFederationRelay(dispatchId, 'to_home')).toHaveLength(1)
    )
    await homeRuntime.syncOrchestrationFederatedDispatch(dispatchId)
    await expect(sent).resolves.toMatchObject({
      ok: true,
      result: { lifecycle: { action: 'failed' } }
    })
    expect(homeDb.getDispatchContextById(dispatchId)?.status).toBe('failed')
    expect(workerDb.getRemoteDispatchAttachment(dispatchId)?.state).toBe('failed')
    return { runId: run.id, taskId: task.id, dispatchId, capability }
  }

  function strandedOnHost(): unknown[] {
    return [...workerDb.getUnreadMessages('Run home'), ...workerDb.getUnreadMessages(RUN_HOME)]
  }

  it.each([
    ['--to the Run home handle the brief prints', {}],
    ['no --to', { to: undefined }]
  ])("reaches the lead's inbox with %s", async (_label, params) => {
    const member = await failedMember()
    expect(workerDb.getRemoteDispatchAttachment(member.dispatchId)?.protocol_version).toBe(6)

    await expect(report(member.capability, params)).resolves.toMatchObject({
      ok: true,
      result: {
        relay: {
          dispatchId: member.dispatchId,
          destination: 'run_home',
          accepted: true
        }
      }
    })

    expect(strandedOnHost()).toEqual([])
    homeRuntime.syncOrchestrationFederationReopenWatch()
    await vi.waitFor(() =>
      expect(
        homeDb
          .getUnreadMessages(`run:${member.runId}`)
          .filter((message) => message.type === 'escalation')
          .map((message) => [message.from_handle, message.body])
      ).toEqual([[`dispatch:${member.dispatchId}`, REPORT]])
    )
    // Why: the report must not turn the failed Dispatch into running work again.
    expect(homeDb.getDispatchContextById(member.dispatchId)?.status).toBe('failed')
    expect(workerDb.getRemoteDispatchAttachment(member.dispatchId)?.state).toBe('failed')
  })

  it("refuses on the host, naming why, when the lead's Orca does not read a failed member", async () => {
    workerCapabilities = workerCapabilities.filter(
      (capability) => capability !== ORCHESTRATION_FEDERATION_FAILED_MEMBER_MAIL_RUNTIME_CAPABILITY
    )
    const member = await failedMember()
    expect(homeDb.getFederatedDispatch(member.dispatchId)?.protocol_version).toBe(5)

    await expect(report(member.capability)).resolves.toMatchObject({
      ok: false,
      error: {
        code: 'dispatch_reopen_unsupported',
        message: expect.stringContaining(`Dispatch ${member.dispatchId} reported failed`)
      }
    })
    expect(workerDb.listPendingFederationRelay(member.dispatchId, 'to_home')).toHaveLength(0)
    expect(strandedOnHost()).toEqual([])
  })

  it('refuses a question, naming the escalation route, since a failed Dispatch does not reopen', async () => {
    const member = await failedMember()

    await expect(report(member.capability, { type: 'question' })).resolves.toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('--type escalation') }
    })
    await expect(
      workerCall(
        'orchestration.ask',
        { to: RUN_HOME, question: 'Rerun at the new head?', timeoutMs: 1 },
        member.capability
      )
    ).resolves.toMatchObject({
      ok: false,
      error: { message: expect.stringContaining('--type escalation') }
    })
    expect(workerDb.listPendingFederationRelay(member.dispatchId, 'to_home')).toHaveLength(0)
    expect(workerDb.getRemoteDispatchAttachment(member.dispatchId)?.state).toBe('failed')
  })

  it('refuses a wrong capability and tells the lead only that a report was refused', async () => {
    const member = await failedMember()

    await expect(report('dcap_not_the_members')).resolves.toMatchObject({
      ok: false,
      error: { code: 'dispatch_capability_invalid' }
    })

    homeRuntime.syncOrchestrationFederationReopenWatch()
    await vi.waitFor(() =>
      expect(
        homeDb
          .getUnreadMessages(`run:${member.runId}`)
          .filter((message) => message.body.includes('was refused on its host'))
      ).toHaveLength(1)
    )
    expect(
      homeDb.getUnreadMessages(`run:${member.runId}`).some((m) => m.body.includes(REPORT))
    ).toBe(false)
  })

  it('refuses on the host, naming why, once the failed member is released', async () => {
    const member = await failedMember()
    workerDb.markRemoteAttachmentReleased(member.dispatchId)

    await expect(report(member.capability)).resolves.toMatchObject({
      ok: false,
      error: {
        code: 'dispatch_inactive',
        message: expect.stringContaining(`Dispatch ${member.dispatchId} on this pane is released`)
      }
    })
    expect(workerDb.listPendingFederationRelay(member.dispatchId, 'to_home')).toHaveLength(0)
  })
})
