import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RELAY_DELIVERY_WAIT_MS } from '../../orchestration/federation-relay-delivery'
import { federationImportRefusalOf } from '../../orchestration/federation-import-refusal'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../shared/protocol-version'
import type { RuntimeRpcResponse } from '../../../../shared/runtime-rpc-envelope'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import type { OrchestrationEnvironmentTransport } from '../../orchestration/environment-transport'
import type { RpcRequest } from '../core'
import { RpcDispatcher } from '../dispatcher'
import { fingerprintAuthenticatedPairingCredential } from '../orchestration-mutation-executor'
import { ORCHESTRATION_METHODS } from './orchestration'
import { TERMINAL_METHODS } from './terminal'
import { SUCCESS_ENVELOPE } from '../../orchestration/worker-done-envelope-fixture'

describe('orchestration federation control mail', () => {
  const homeToken = 'run-home-device-token'
  const homeFingerprint = fingerprintAuthenticatedPairingCredential(homeToken)
  const workerToken = 'worker-local-token'
  const workerPeerFingerprint = 'worker-peer'
  const coordinatorPaneKey = 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const workerPaneKey = 'tab_worker:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const processIncarnation = 'worker-runtime:pty:1'
  let homeDb: OrchestrationDb
  let workerDb: OrchestrationDb
  let homeRuntime: OrcaRuntimeService
  let workerRuntime: OrcaRuntimeService
  let homeDispatcher: RpcDispatcher
  let workerDispatcher: RpcDispatcher
  let dispatchId: string
  let runId: string

  beforeEach(() => {
    workerDb = new OrchestrationDb(':memory:')
    workerRuntime = new OrcaRuntimeService()
    workerRuntime.setOrchestrationDb(workerDb)
    vi.spyOn(workerRuntime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_worker' ? workerPaneKey : null
    )
    vi.spyOn(workerRuntime, 'getTerminalProcessIncarnation').mockImplementation((handle) =>
      handle === 'term_worker' ? processIncarnation : null
    )
    workerDispatcher = new RpcDispatcher({
      runtime: workerRuntime,
      methods: ORCHESTRATION_METHODS
    })

    const transport: OrchestrationEnvironmentTransport = {
      resolve: () => ({
        environmentId: 'environment_worker',
        name: 'worker',
        peerFingerprint: workerPeerFingerprint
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
        const response = (await workerDispatcher.dispatch(
          {
            id: `remote_${method}`,
            authToken: homeToken,
            method,
            params,
            orchestrationContractVersion: envelope?.orchestrationContractVersion,
            orchestrationRequestId: envelope?.orchestrationRequestId
          },
          { authenticatedCallerFingerprint: homeFingerprint }
        )) as RuntimeRpcResponse<unknown>
        return response
      }
    }
    homeDb = new OrchestrationDb(':memory:')
    homeRuntime = new OrcaRuntimeService(null, undefined, {
      orchestrationEnvironmentTransport: transport
    })
    homeRuntime.setOrchestrationDb(homeDb)
    vi.spyOn(homeRuntime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_coord' ? coordinatorPaneKey : null
    )
    homeDispatcher = new RpcDispatcher({
      runtime: homeRuntime,
      methods: ORCHESTRATION_METHODS
    })

    const run = homeDb.createRun({
      objective: 'Federated control mail',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey
    })
    runId = run.id
    const task = homeDb.createTask({ spec: 'Wait for coordinator guidance', runId })
    const started = homeDb.createStartingWorkerDispatch({
      taskId: task.id,
      startOptions: {},
      federation: {
        environmentId: 'environment_worker',
        environmentName: 'worker',
        peerFingerprint: workerPeerFingerprint,
        protocolVersion: 2
      }
    })
    dispatchId = started.dispatch.id
    homeDb.markWorkerDispatchReady(dispatchId)

    workerDb.createRemoteDispatchAttachment({
      dispatchId,
      taskId: task.id,
      homePeerFingerprint: homeFingerprint,
      protocolVersion: 2,
      runtimeEpoch: workerRuntime.getRuntimeId(),
      mutationReceipt: {
        callerFingerprint: homeFingerprint,
        requestId: 'attach-worker',
        method: 'orchestration.federationAttachStart',
        payloadHash: 'attach-worker-payload'
      }
    })
    workerDb.prepareRemoteAttachmentAuthority({
      dispatchId,
      paneKey: workerPaneKey,
      processIncarnation,
      worktreeId: 'repo::worker',
      terminalHandle: 'term_worker',
      setupState: 'not_applicable',
      effects: []
    })
    workerDb.markRemoteAttachmentReady(dispatchId)
  })

  afterEach(() => {
    homeRuntime.stopOrchestrationFederationRelay()
    homeDb.close()
    workerDb.close()
  })

  it('routes an exact Dispatch message through the durable relay', async () => {
    vi.spyOn(homeRuntime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {})
    const sent = await homeDispatcher.dispatch({
      id: 'send-control',
      authToken: 'coordinator-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'send-control-request',
      method: 'orchestration.send',
      params: {
        from: 'term_coord',
        to: `dispatch:${dispatchId}`,
        subject: 'Continue',
        body: 'Run the focused follow-up.',
        type: 'status'
      }
    })

    expect(sent).toMatchObject({
      ok: true,
      result: { relay: { dispatchId, accepted: true } }
    })
    expect(homeDb.listPendingFederationRelay(dispatchId, 'to_worker')).toHaveLength(1)

    await homeRuntime.syncOrchestrationFederation()
    const checked = await workerDispatcher.dispatch(checkRequest('check-imported'))

    expect(checked).toMatchObject({
      ok: true,
      result: {
        dispatchId,
        count: 1,
        messages: [
          {
            to_handle: `dispatch:${dispatchId}`,
            subject: 'Continue',
            body: 'Run the focused follow-up.'
          }
        ]
      }
    })
    expect(homeDb.listPendingFederationRelay(dispatchId, 'to_worker')).toHaveLength(0)
  })

  // ORCA-1267: a reply that only landed at home read ok and never reached the member.
  it("relays the lead's reply to a remote member's escalation to its host", async () => {
    vi.spyOn(homeRuntime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {
      void homeRuntime.syncOrchestrationFederation()
    })
    const escalation = homeDb.insertMessage({
      from: `dispatch:${dispatchId}`,
      to: `run:${runId}`,
      subject: 'Blocked',
      body: 'Which port?',
      type: 'escalation',
      runId
    })

    const replied = await homeDispatcher.dispatch({
      id: 'reply-escalation',
      authToken: 'coordinator-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'reply-escalation-request',
      method: 'orchestration.reply',
      params: { from: 'term_coord', id: escalation.id, body: 'Use 8080' }
    })

    expect(replied).toMatchObject({
      ok: true,
      result: {
        message: { from_handle: `run:${runId}`, thread_id: escalation.id },
        relay: { dispatchId, delivered: true }
      }
    })
    expect(homeDb.getMessageById(escalation.id)?.read).toBe(1)
    await expect(workerDispatcher.dispatch(checkRequest('check-reply'))).resolves.toMatchObject({
      ok: true,
      result: { count: 1, messages: [{ subject: 'Re: Blocked', body: 'Use 8080' }] }
    })
  })

  // ORCA-1344: a member still starting got a home-only reply it never saw.
  it("holds the lead's reply to a starting remote member and delivers it once the member is ready", async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    try {
      vi.spyOn(homeRuntime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {})
      const starting = startRemoteMember('term_starting')
      const escalation = homeDb.insertMessage({
        from: `dispatch:${starting}`,
        to: `run:${runId}`,
        subject: 'Blocked',
        body: 'Which port?',
        type: 'escalation',
        runId
      })

      const pending = homeDispatcher.dispatch({
        id: 'reply-starting',
        authToken: 'coordinator-token',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'reply-starting-request',
        method: 'orchestration.reply',
        params: { from: 'term_coord', id: escalation.id, body: 'Use 8080' }
      })
      await vi.advanceTimersByTimeAsync(RELAY_DELIVERY_WAIT_MS + 1_000)
      await expect(pending).resolves.toMatchObject({
        ok: true,
        result: {
          message: { thread_id: escalation.id },
          relay: { dispatchId: starting, delivered: false, heldUntilReady: true }
        }
      })
      await homeRuntime.syncOrchestrationFederation()
      expect(homeDb.listPendingFederationRelay(starting, 'to_worker')).toHaveLength(1)

      homeDb.markWorkerDispatchReady(starting)
      workerDb.markRemoteAttachmentReady(starting)
      await homeRuntime.syncOrchestrationFederation()

      expect(homeDb.listPendingFederationRelay(starting, 'to_worker')).toHaveLength(0)
      await expect(
        workerDispatcher.dispatch(
          checkRequest('check-starting-reply', false, 5_000, undefined, 'term_starting')
        )
      ).resolves.toMatchObject({
        ok: true,
        result: { count: 1, messages: [{ subject: 'Re: Blocked', body: 'Use 8080' }] }
      })
    } finally {
      vi.useRealTimers()
    }
  })

  // ORCA-1344: a shell with no Orca identity saved its reply to remote mail at home only.
  it('refuses a reply to remote mail from a shell with no Orca identity, with the reason', async () => {
    vi.spyOn(homeRuntime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {})
    const escalation = homeDb.insertMessage({
      from: `dispatch:${dispatchId}`,
      to: `run:${runId}`,
      subject: 'Blocked',
      body: 'Which port?',
      type: 'escalation',
      runId
    })

    const replied = await homeDispatcher.dispatch({
      id: 'reply-identityless',
      authToken: 'coordinator-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'reply-identityless-request',
      method: 'orchestration.reply',
      params: { id: escalation.id, body: 'Use 8080' }
    })

    expect(replied).toMatchObject({
      ok: false,
      error: {
        code: 'orchestration_sender_unauthenticated',
        message: expect.stringContaining('--from')
      }
    })
    expect(homeDb.getMessageById(escalation.id)?.read).toBe(0)
    expect(homeDb.getUnreadMessages(`dispatch:${dispatchId}`)).toHaveLength(0)
    expect(homeDb.listPendingFederationRelay(dispatchId, 'to_worker')).toHaveLength(0)
  })

  // ORCA-1439: a question sent with `send --type question` has no host record, so the host refused
  // the lead's reply and every relay queued behind it stayed 'host has not taken it' for hours.
  it('delivers a reply to a question the member sent instead of asked, and the mail behind it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
    try {
      vi.spyOn(homeRuntime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {})
      workerDb.enqueueFederationRelay({
        dispatchId,
        direction: 'to_home',
        kind: 'question',
        payload: JSON.stringify({
          from: 'term_worker',
          subject: 'Edit TC-4868?',
          body: 'May I edit it in place?',
          type: 'question',
          priority: 'normal',
          threadId: null,
          payload: null
        })
      })
      await homeRuntime.syncOrchestrationFederation()
      const [question] = homeDb.getUnreadMessages(`run:${runId}`, ['question'])
      await homeDispatcher.dispatch({
        id: 'reply-sent-question',
        authToken: 'coordinator-token',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'reply-sent-question-request',
        method: 'orchestration.reply',
        params: { from: 'term_coord', id: question.id, body: 'Yes, edit it in place.' }
      })
      await homeRuntime.syncOrchestrationFederation()
      const queuedBehind = homeDispatcher.dispatch({
        id: 'send-behind-reply',
        authToken: 'coordinator-token',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'send-behind-reply-request',
        method: 'orchestration.send',
        params: {
          from: 'term_coord',
          to: `dispatch:${dispatchId}`,
          subject: 'Next',
          type: 'status'
        }
      })
      await vi.advanceTimersByTimeAsync(RELAY_DELIVERY_WAIT_MS + 1_000)
      await expect(queuedBehind).resolves.toMatchObject({
        ok: true,
        result: {
          relay: { delivered: false, hostRefusal: expect.stringContaining('question_not_found') }
        }
      })

      await homeRuntime.syncOrchestrationFederation()

      expect(homeDb.listPendingFederationRelay(dispatchId, 'to_worker')).toHaveLength(0)
      expect(federationImportRefusalOf(homeRuntime, dispatchId)).toBeUndefined()
      await expect(
        workerDispatcher.dispatch(checkRequest('check-sent-question-reply'))
      ).resolves.toMatchObject({
        ok: true,
        result: {
          count: 2,
          messages: [
            { body: 'Yes, edit it in place.', thread_id: question.id },
            { subject: 'Next' }
          ]
        }
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns remote-attached worker terminal mail alongside Dispatch mail without crossing recipients', async () => {
    const direct = workerDb.insertMessage({
      from: 'term_other_run',
      to: 'term_worker',
      subject: 'Direct remote worker mail'
    })
    const scoped = workerDb.insertMessage({
      from: 'term_coord',
      to: `dispatch:${dispatchId}`,
      subject: 'Remote Dispatch mail'
    })
    const foreign = workerDb.insertMessage({
      from: 'term_coord',
      to: 'term_other',
      subject: 'Other terminal mail'
    })

    const checked = await workerDispatcher.dispatch(checkRequest('check-remote-direct'))
    expect(checked).toMatchObject({
      ok: true,
      result: {
        count: 2,
        messages: [{ id: direct.id }, { id: scoped.id }]
      }
    })
    expect(workerDb.getMessageById(direct.id)?.read).toBe(1)
    expect(workerDb.getMessageById(foreign.id)?.read).toBe(0)
  })

  it('wakes a remote worker waiter when control mail imports', async () => {
    const waiting = workerDispatcher.dispatch(checkRequest('wait-for-control', true))
    await Promise.resolve()

    const imported = await dispatchImport(importRequest('import-control', 1, 'relay-control'))

    expect(imported).toMatchObject({
      ok: true,
      result: { acknowledgedThrough: 1, imported: 1 }
    })
    await expect(waiting).resolves.toMatchObject({
      ok: true,
      result: {
        dispatchId,
        count: 1,
        messages: [{ id: 'relay-control', subject: 'Continue' }]
      }
    })
  })

  it('accepts a repeated import after a lost acknowledgment without duplicating mail', async () => {
    const first = await dispatchImport(importRequest('first-import', 1, 'relay-control'))
    const repeated = await dispatchImport(
      importRequest('repeated-import', 1, 'different-message-id')
    )

    expect(first).toMatchObject({ ok: true, result: { imported: 1 } })
    expect(repeated).toMatchObject({ ok: true, result: { imported: 0 } })
    expect(workerDb.getUnreadMessages(`dispatch:${dispatchId}`)).toHaveLength(1)
  })

  it('does not deliver pending control mail after worker completion', async () => {
    vi.spyOn(homeRuntime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {})
    await homeDispatcher.dispatch({
      id: 'send-stale-control',
      authToken: 'coordinator-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: 'send-stale-control-request',
      method: 'orchestration.send',
      params: {
        from: 'term_coord',
        to: `dispatch:${dispatchId}`,
        subject: 'Stale follow-up',
        body: 'This must not arrive after completion.',
        type: 'status'
      }
    })
    const waiting = workerDispatcher.dispatch(checkRequest('wait-before-completion', true, 30))
    await Promise.resolve()

    const taskId = homeDb.getDispatchContextById(dispatchId)!.task_id
    workerDb.enqueueFederationRelay({
      dispatchId,
      direction: 'to_home',
      kind: 'worker_done',
      payload: JSON.stringify({
        from: `dispatch:${dispatchId}`,
        subject: 'Done',
        body: 'Completed before the follow-up arrived.',
        type: 'worker_done',
        priority: 'normal',
        threadId: null,
        payload: JSON.stringify({
          taskId,
          dispatchId,
          outcome: 'succeeded',
          envelope: SUCCESS_ENVELOPE,
          filesModified: []
        })
      }),
      settleRemoteOutcome: 'succeeded'
    })

    await homeRuntime.syncOrchestrationFederation()

    expect(homeDb.getWorkerDispatch(dispatchId)?.state).toBe('succeeded')
    expect(workerDb.getUnreadMessages(`dispatch:${dispatchId}`)).toHaveLength(0)
    expect(homeDb.listPendingFederationRelay(dispatchId, 'to_worker')).toHaveLength(1)
    await expect(
      dispatchImport(importRequest('late-direct-import', 1, 'late-control'))
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'dispatch_inactive' }
    })
    await expect(waiting).resolves.toMatchObject({
      ok: true,
      result: { count: 0 }
    })
  })

  it('wakes only waiters whose filter matches an imported control message', async () => {
    const escalationWaiter = workerDispatcher.dispatch(
      checkRequest('wait-escalation', true, 1_000, 'escalation')
    )
    const statusWaiter = workerDispatcher.dispatch(checkRequest('wait-status', true, 30, 'status'))
    await Promise.resolve()

    await dispatchImport(importRequest('import-escalation', 1, 'relay-escalation', 'escalation'))

    await expect(escalationWaiter).resolves.toMatchObject({
      ok: true,
      result: {
        count: 1,
        messages: [{ id: 'relay-escalation', type: 'escalation' }]
      }
    })
    await expect(statusWaiter).resolves.toMatchObject({
      ok: true,
      result: { count: 0, timedOut: true }
    })
  })

  describe("a remote member's terminal handle sent from its home (ORCA-976)", () => {
    beforeEach(() => {
      homeDb.updateFederatedDispatchResources({
        dispatchId,
        remoteRuntimeEpoch: workerRuntime.getRuntimeId(),
        worktreeId: 'repo::worker',
        terminalHandle: 'term_worker'
      })
    })

    it('relays mail to the handle through its Dispatch instead of queueing it at home', async () => {
      vi.spyOn(homeRuntime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {})
      const sent = await homeDispatcher.dispatch({
        id: 'send-to-handle',
        authToken: 'coordinator-token',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'send-to-handle-request',
        method: 'orchestration.send',
        params: {
          from: 'term_coord',
          to: 'term_worker',
          subject: 'Follow up',
          body: 'Address the review comment.',
          type: 'status'
        }
      })

      expect(sent).toMatchObject({
        ok: true,
        result: { relay: { dispatchId, destination: 'worker', accepted: true } }
      })
      expect(homeDb.getUnreadMessages('term_worker')).toHaveLength(0)

      await homeRuntime.syncOrchestrationFederation()
      await expect(
        workerDispatcher.dispatch(checkRequest('check-handle-mail'))
      ).resolves.toMatchObject({
        ok: true,
        result: { count: 1, messages: [{ subject: 'Follow up' }] }
      })
    })

    // Why: Arthur's lead got ok for sends he had not seen; the send must say so (ORCA-1301).
    it('reports a send its host never takes as not delivered', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] })
      try {
        vi.spyOn(homeRuntime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {})
        const pending = homeDispatcher.dispatch({
          id: 'send-undelivered',
          authToken: 'coordinator-token',
          orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
          orchestrationRequestId: 'send-undelivered-request',
          method: 'orchestration.send',
          params: { from: 'term_coord', to: 'term_worker', subject: 'Stop', type: 'status' }
        })
        await vi.advanceTimersByTimeAsync(RELAY_DELIVERY_WAIT_MS + 1_000)

        await expect(pending).resolves.toMatchObject({
          ok: true,
          result: { relay: { dispatchId, delivered: false, deliveredAt: null } }
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it('reports a send its host took as delivered, with when', async () => {
      vi.spyOn(homeRuntime, 'ensureOrchestrationFederationRelay').mockImplementation(() => {
        void homeRuntime.syncOrchestrationFederation()
      })
      const sent = await homeDispatcher.dispatch({
        id: 'send-delivered',
        authToken: 'coordinator-token',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'send-delivered-request',
        method: 'orchestration.send',
        params: { from: 'term_coord', to: 'term_worker', subject: 'Stop', type: 'status' }
      })

      expect(sent).toMatchObject({
        ok: true,
        result: { relay: { dispatchId, delivered: true, deliveredAt: expect.any(String) } }
      })
    })

    it('fails loudly for a host too old to take control mail, never queueing it at home', async () => {
      const task = homeDb.createTask({ spec: 'Older host member', runId })
      const old = homeDb.createStartingWorkerDispatch({
        taskId: task.id,
        startOptions: {},
        federation: {
          environmentId: 'environment_old',
          environmentName: 'old-host',
          peerFingerprint: 'old-peer',
          protocolVersion: 1
        }
      })
      homeDb.markWorkerDispatchReady(old.dispatch.id)
      homeDb.updateFederatedDispatchResources({
        dispatchId: old.dispatch.id,
        remoteRuntimeEpoch: 'old-epoch',
        worktreeId: 'repo::old',
        terminalHandle: 'term_old'
      })
      const sent = await homeDispatcher.dispatch({
        id: 'send-to-old-handle',
        authToken: 'coordinator-token',
        orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
        orchestrationRequestId: 'send-to-old-handle-request',
        method: 'orchestration.send',
        params: { from: 'term_coord', to: 'term_old', subject: 'Too old', type: 'status' }
      })

      expect(sent).toMatchObject({ ok: false, error: { code: 'capability_unsupported' } })
      expect(homeDb.getUnreadMessages('term_old')).toHaveLength(0)
    })

    it('answers terminal.send with the host the handle runs on', async () => {
      const terminals = new RpcDispatcher({ runtime: homeRuntime, methods: TERMINAL_METHODS })
      const send = (terminal: string) =>
        terminals.dispatch({
          id: `send-${terminal}`,
          authToken: 'coordinator-token',
          method: 'terminal.send',
          params: { terminal, text: 'continue', enter: true }
        })

      await expect(send('term_worker')).resolves.toMatchObject({
        ok: false,
        error: {
          code: 'terminal_handle_stale',
          message: expect.stringContaining('--environment worker --terminal term_worker'),
          data: { host: 'worker', environmentId: 'environment_worker' }
        }
      })
      // Why: any other handle keeps the home's own answer, with no host named.
      const unknown = (await send('term_nobody')) as { ok: false; error: { data?: unknown } }
      expect(unknown.ok).toBe(false)
      expect(unknown.error.data).toBeUndefined()
    })

    // Why: a lead's read of a live member on m1 said only terminal_handle_stale (ORCA-1301).
    it('answers terminal.read with the host the handle runs on', async () => {
      const terminals = new RpcDispatcher({ runtime: homeRuntime, methods: TERMINAL_METHODS })
      const read = (terminal: string) =>
        terminals.dispatch({
          id: `read-${terminal}`,
          authToken: 'coordinator-token',
          method: 'terminal.read',
          params: { terminal }
        })

      await expect(read('term_worker')).resolves.toMatchObject({
        ok: false,
        error: {
          code: 'terminal_handle_stale',
          message: expect.stringContaining(
            'terminal read --environment worker --terminal term_worker'
          ),
          data: { host: 'worker', environmentId: 'environment_worker' }
        }
      })
      const unknown = (await read('term_nobody')) as { ok: false; error: { data?: unknown } }
      expect(unknown.ok).toBe(false)
      expect(unknown.error.data).toBeUndefined()
    })
  })

  // A second remote member that Orca is still starting on both ends (ORCA-1344).
  function startRemoteMember(terminalHandle: string): string {
    const paneKey = 'tab_starting:cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const incarnation = 'worker-runtime:pty:2'
    vi.mocked(workerRuntime.getTerminalPaneKey).mockImplementation((handle) =>
      handle === 'term_worker' ? workerPaneKey : handle === terminalHandle ? paneKey : null
    )
    vi.mocked(workerRuntime.getTerminalProcessIncarnation).mockImplementation((handle) =>
      handle === 'term_worker' ? processIncarnation : handle === terminalHandle ? incarnation : null
    )
    const task = homeDb.createTask({ spec: 'Still starting', runId })
    const started = homeDb.createStartingWorkerDispatch({
      taskId: task.id,
      startOptions: {},
      federation: {
        environmentId: 'environment_worker',
        environmentName: 'worker',
        peerFingerprint: workerPeerFingerprint,
        protocolVersion: 2
      }
    })
    const id = started.dispatch.id
    workerDb.createRemoteDispatchAttachment({
      dispatchId: id,
      taskId: task.id,
      homePeerFingerprint: homeFingerprint,
      protocolVersion: 2,
      runtimeEpoch: workerRuntime.getRuntimeId(),
      mutationReceipt: {
        callerFingerprint: homeFingerprint,
        requestId: 'attach-starting',
        method: 'orchestration.federationAttachStart',
        payloadHash: 'attach-starting-payload'
      }
    })
    workerDb.prepareRemoteAttachmentAuthority({
      dispatchId: id,
      paneKey,
      processIncarnation: incarnation,
      worktreeId: 'repo::starting',
      terminalHandle,
      setupState: 'not_applicable',
      effects: []
    })
    return id
  }

  function checkRequest(
    id: string,
    wait = false,
    timeoutMs = 5_000,
    types?: string,
    terminal = 'term_worker'
  ): RpcRequest {
    return {
      id,
      authToken: workerToken,
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      method: 'orchestration.check',
      params: {
        terminal,
        wait,
        timeoutMs,
        types
      }
    }
  }

  function importRequest(
    id: string,
    sequence: number,
    messageId: string,
    type = 'status'
  ): RpcRequest {
    return {
      id,
      authToken: homeToken,
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      method: 'orchestration.federationImport',
      params: {
        dispatchId,
        items: [
          {
            dispatch_id: dispatchId,
            direction: 'to_worker',
            sequence,
            message_id: messageId,
            kind: 'control_message',
            payload: JSON.stringify({
              from: `run:${runId}`,
              subject: 'Continue',
              body: 'Run the focused follow-up.',
              type,
              priority: 'normal',
              threadId: null,
              payload: null
            })
          }
        ]
      }
    }
  }

  function dispatchImport(request: RpcRequest) {
    return workerDispatcher.dispatch(request, {
      authenticatedCallerFingerprint: homeFingerprint
    })
  }
})
