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

const WORKER_PANE = 'tab_worker:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

describe('lead mail to a remote member idle at its prompt after Done (ORCA-1434)', () => {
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
        environmentId: 'environment_windows',
        name: 'windows',
        peerFingerprint: 'windows_peer_fingerprint'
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

  function leadSend(dispatchId: string, params: Record<string, unknown> = {}) {
    requests += 1
    return homeDispatcher.dispatch({
      id: `rpc_lead_${requests}`,
      authToken: 'coordinator-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: `lead_request_${requests}`,
      method: 'orchestration.send',
      params: {
        from: 'term_coord',
        to: `dispatch:${dispatchId}`,
        subject: 'Follow-up',
        body: 'Also cover the Linux path.',
        type: 'status',
        ...params
      }
    }) as Promise<RuntimeRpcResponse<unknown>>
  }

  async function reportDone(taskId: string, dispatchId: string, capability: string) {
    const sent = workerCall(
      'orchestration.send',
      {
        subject: 'Done',
        body: 'Finished the audit.',
        type: 'worker_done',
        payload: JSON.stringify({
          taskId,
          dispatchId,
          outcome: 'succeeded',
          envelope: SUCCESS_ENVELOPE
        })
      },
      capability
    )
    await vi.waitFor(() =>
      expect(workerDb.listPendingFederationRelay(dispatchId, 'to_home')).toHaveLength(1)
    )
    await homeRuntime.syncOrchestrationFederatedDispatch(dispatchId)
    return sent
  }

  async function startedMember() {
    const run = homeDb.createRun({
      objective: 'Mac to Windows',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    })
    const task = homeDb.createTask({
      spec: 'Audit Windows behavior',
      runId: run.id
    })
    expect(await homeDispatcher.dispatch(startRequest(task.id))).toMatchObject({
      ok: true
    })
    homeRuntime.stopOrchestrationFederationRelay()
    const dispatchId = homeDb.getDispatchContext(task.id)!.id
    const prompt = vi.mocked(workerRuntime.sendTerminalAgentPrompt).mock.calls[0]?.[1] ?? ''
    const capability = prompt.match(/--dispatch-capability (dcap_[A-Za-z0-9_-]+)/)?.[1] as string
    return { taskId: task.id, dispatchId, capability }
  }

  async function settle(member: { taskId: string; dispatchId: string; capability: string }) {
    await expect(
      reportDone(member.taskId, member.dispatchId, member.capability)
    ).resolves.toMatchObject({
      ok: true,
      result: { lifecycle: { action: 'completed' } }
    })
    expect(workerDb.getRemoteDispatchAttachment(member.dispatchId)?.state).toBe('succeeded')
  }

  /** The member's Claude pane on its host, idle at its prompt; returns its PTY writes. */
  function memberPane(): ReturnType<typeof vi.fn> {
    const write = vi.fn().mockReturnValue(true)
    workerRuntime.setPtyController({
      write,
      kill: vi.fn(),
      getForegroundProcess: async () => null
    })
    workerRuntime.attachWindow(1)
    const [tabId, leafId] = WORKER_PANE.split(':')
    const worktreeId = 'repo::windows-worktree'
    workerRuntime.syncWindowGraph(1, {
      tabs: [
        {
          tabId,
          worktreeId,
          title: 'Claude',
          activeLeafId: leafId,
          layout: null
        }
      ],
      leaves: [
        {
          tabId,
          worktreeId,
          leafId,
          paneRuntimeId: 1,
          ptyId: 'pty-1',
          paneTitle: null
        }
      ]
    })
    agentTitle('Claude working')
    agentTitle('Claude done')
    write.mockClear()
    return write
  }

  /** The member's pane as only its host's runtime owns it: no window mounted it (ORCA-1704). */
  function unmountedMemberPane(): ReturnType<typeof vi.fn> {
    const write = vi.fn().mockReturnValue(true)
    workerRuntime.setPtyController({
      write,
      kill: vi.fn(),
      getForegroundProcess: async () => null
    })
    workerRuntime.preAllocateHandleForPty('pty-1')
    const [tabId, leafId] = WORKER_PANE.split(':')
    workerRuntime.registerPty('pty-1', 'repo::windows-worktree', null, { tabId, leafId })
    agentTitle('Claude working')
    agentTitle('Claude done')
    write.mockClear()
    return write
  }

  let titleAt = 100
  function agentTitle(title: string): void {
    workerRuntime.onPtyData('pty-1', `\x1b]0;${title}\x07`, (titleAt += 1))
  }

  /** Lead mail the host imports while the member works, then the member's worker_done. */
  async function mailWhileBusyThenDone() {
    const member = await startedMember()
    const write = memberPane()
    agentTitle('Claude working')
    await expect(leadSend(member.dispatchId)).resolves.toMatchObject({
      ok: true
    })
    await homeRuntime.syncOrchestrationFederatedDispatch(member.dispatchId)
    expect(workerDb.getUnreadMessages(`dispatch:${member.dispatchId}`)).toHaveLength(1)
    await settle(member)
    return { ...member, write }
  }

  it('points the member at that mail and submits it when it goes idle after Done', async () => {
    const { write } = await mailWhileBusyThenDone()
    expect(write).not.toHaveBeenCalled()

    agentTitle('Claude done')

    await vi.waitFor(() =>
      expect(write).toHaveBeenCalledWith(
        'pty-1',
        '\nYou have 1 orchestration message. Run `orca orchestration check`.\n'
      )
    )
    await vi.waitFor(() => expect(write).toHaveBeenCalledWith('pty-1', '\r'))
  })

  it("returns that mail from the member's check after Done", async () => {
    const { dispatchId } = await mailWhileBusyThenDone()

    const checked = (await workerDispatcher.dispatch({
      id: 'rpc_member_check',
      authToken: 'worker-local-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      method: 'orchestration.check',
      params: { terminal: 'term_windows_worker' }
    })) as RuntimeRpcResponse<{
      messages: { subject: string; body: string }[]
    }>

    expect(checked).toMatchObject({
      ok: true,
      result: { dispatchId, messages: [{ subject: 'Follow-up' }] }
    })
    expect(workerDb.getUnreadMessages(`dispatch:${dispatchId}`)).toHaveLength(0)
  })

  it('points the member at a follow-up that arrives after Done', async () => {
    const member = await startedMember()
    await settle(member)
    const write = memberPane()

    await expect(leadSend(member.dispatchId)).resolves.toMatchObject({
      ok: true
    })
    await homeRuntime.syncOrchestrationFederatedDispatch(member.dispatchId)

    await vi.waitFor(() =>
      expect(write).toHaveBeenCalledWith('pty-1', expect.stringContaining('orchestration message'))
    )
    await vi.waitFor(() => expect(write).toHaveBeenCalledWith('pty-1', '\r'))
  })

  describe('to a member whose pane no window mounted (ORCA-1704)', () => {
    it('points the member at mail it got while working once its PTY goes idle', async () => {
      const member = await startedMember()
      const write = unmountedMemberPane()
      agentTitle('Claude working')
      await expect(leadSend(member.dispatchId)).resolves.toMatchObject({ ok: true })
      await homeRuntime.syncOrchestrationFederatedDispatch(member.dispatchId)
      expect(workerDb.getUnreadMessages(`dispatch:${member.dispatchId}`)).toHaveLength(1)
      expect(write).not.toHaveBeenCalled()

      agentTitle('Claude done')

      await vi.waitFor(() =>
        expect(write).toHaveBeenCalledWith(
          'pty-1',
          '\nYou have 1 orchestration message. Run `orca orchestration check`.\n'
        )
      )
      await vi.waitFor(() => expect(write).toHaveBeenCalledWith('pty-1', '\r'))
    })

    it('points an idle member at mail as its host takes it', async () => {
      const member = await startedMember()
      const write = unmountedMemberPane()

      await expect(leadSend(member.dispatchId)).resolves.toMatchObject({ ok: true })
      await homeRuntime.syncOrchestrationFederatedDispatch(member.dispatchId)

      await vi.waitFor(() =>
        expect(write).toHaveBeenCalledWith(
          'pty-1',
          expect.stringContaining('orchestration message')
        )
      )
      await vi.waitFor(() => expect(write).toHaveBeenCalledWith('pty-1', '\r'))
    })
  })
})
