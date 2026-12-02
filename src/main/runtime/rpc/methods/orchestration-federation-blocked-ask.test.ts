import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../shared/protocol-version'
import type { RuntimeRpcResponse } from '../../../../shared/runtime-rpc-envelope'
import type { RuntimeTerminalSend } from '../../../../shared/runtime-types'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import type { OrchestrationEnvironmentTransport } from '../../orchestration/environment-transport'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATION_METHODS } from './orchestration'
import { TERMINAL_METHODS } from './terminal'
import { createFederationWorkerStartRequest as startRequest } from './orchestration-federation-test-request'
import { configureWorkerRuntime } from './orchestration-federation-worker-runtime-mocks'

const COORD_PANE = 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

// ORCA-1541: the member blocked in ask ran on a paired host (koombea); the lead acked its question
// at home and answered with `terminal send`, which only queued the text in the member's input.
describe('a paired-host member blocked in orchestration ask', () => {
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
    vi.spyOn(workerRuntime, 'resolveLiveLeafForHandle').mockReturnValue(null)
    workerDispatcher = new RpcDispatcher({
      runtime: workerRuntime,
      methods: [...ORCHESTRATION_METHODS, ...TERMINAL_METHODS]
    })
    const transport: OrchestrationEnvironmentTransport = {
      resolve: () => ({
        environmentId: 'environment_koombea',
        name: 'koombea',
        peerFingerprint: 'koombea_peer_fingerprint'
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
      handle === 'term_coord' ? COORD_PANE : null
    )
  })

  afterEach(() => {
    homeRuntime.stopOrchestrationFederationRelay()
    homeDb.close()
    workerDb.close()
    vi.restoreAllMocks()
  })

  async function call<T>(
    dispatcher: RpcDispatcher,
    method: string,
    params: Record<string, unknown>,
    capability?: string
  ): Promise<T> {
    const response = (await dispatcher.dispatch({
      id: `rpc_${method}_${Math.random()}`,
      authToken: 'token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: `request_${Math.random()}`,
      orchestrationCapability: capability,
      method,
      params
    })) as RuntimeRpcResponse<T>
    if (!response.ok) {
      throw new Error(JSON.stringify(response))
    }
    return response.result
  }

  const leadSendsToMember = async (): Promise<RuntimeTerminalSend> =>
    (
      await call<{ send: RuntimeTerminalSend }>(workerDispatcher, 'terminal.send', {
        terminal: 'term_windows_worker',
        text: 'yes, dequeue it',
        enter: true,
        agentPrompt: true,
        client: { id: 'orca-cli', type: 'desktop' }
      })
    ).send

  it('names the question the lead must reply to, on the host send and on the home ack', async () => {
    const run = homeDb.createRun({
      objective: 'Members on koombea',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: COORD_PANE
    })
    const task = homeDb.createTask({ spec: 'Dequeue or not', runId: run.id })
    expect((await homeDispatcher.dispatch(startRequest(task.id))).ok).toBe(true)
    const prompt = vi.mocked(workerRuntime.sendTerminalAgentPrompt).mock.calls[0]?.[1] ?? ''
    const capability = prompt.match(/--dispatch-capability (dcap_[A-Za-z0-9_-]+)/)?.[1]
    const ask = call<{ answer: string }>(
      workerDispatcher,
      'orchestration.ask',
      { from: 'term_windows_worker', question: 'Dequeue #1526?', timeoutMs: 60_000 },
      capability
    )
    await vi.waitFor(async () => {
      await homeRuntime.syncOrchestrationFederation()
      expect(homeDb.listPendingQuestions(task.run_id)).toHaveLength(1)
    })
    const questionId = homeDb.listPendingQuestions(task.run_id)[0].id

    expect(await leadSendsToMember()).toMatchObject({
      accepted: true,
      blockedInAsk: { questionId }
    })

    const first = await call<{ deliveryId: string }>(homeDispatcher, 'orchestration.check', {
      terminal: 'term_coord'
    })
    const acked = await call<{ unansweredQuestions?: { id: string }[] }>(
      homeDispatcher,
      'orchestration.check',
      { terminal: 'term_coord', ack: first.deliveryId }
    )
    expect(acked.unansweredQuestions?.map((question) => question.id)).toEqual([questionId])

    await call(homeDispatcher, 'orchestration.reply', {
      id: questionId,
      body: 'yes',
      from: 'term_coord'
    })
    await homeRuntime.syncOrchestrationFederation()
    await expect(ask).resolves.toMatchObject({ answer: 'yes' })
    expect((await leadSendsToMember()).blockedInAsk).toBeUndefined()
  })
})
