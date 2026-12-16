/* eslint-disable max-lines -- Why: RPC method definitions co-locate param schemas with handlers; splitting by method would scatter the shared enums and Zod transforms without reducing complexity. */
import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { OptionalFiniteNumber, OptionalString, OptionalBoolean, requiredString } from '../schemas'
import {
  isEquivalentPaneKey,
  LEGACY_CONTRACT_VERSION,
  type MessageType,
  type MessagePriority,
  type OrchestrationDb,
  type TaskStatus
} from '../../orchestration/db'
import { MESSAGE_PRIORITIES, MESSAGE_TYPES } from '../../orchestration/types'
import { buildDispatchPreamble } from '../../orchestration/preamble'
import { formatMessageBanner } from '../../orchestration/formatter'
import { isGroupAddress, resolveGroupAddress } from '../../orchestration/groups'
import {
  hasLifecycleAuthority,
  reconcileLifecycleMessage
} from '../../orchestration/lifecycle-reconciliation'
import { waitForFederatedLifecycleSettlement } from '../../orchestration/federation-lifecycle-settlement'
import {
  describeDeadHeartbeatSender,
  logHeartbeatRejection,
  rejectHeartbeatQuietly
} from '../../orchestration/dead-heartbeat-sender'
import { abbreviateOrchestrationTasks } from '../../../../shared/orchestration-task-summary'
import {
  ORCHESTRATION_LEGACY_RUN_ID,
  orchestrationSkillRecoveryData
} from '../../../../shared/orchestration-rpc-contract'
import { clampOrchestrationAskTimeoutMs } from '../../../../shared/orchestration-ask-timeout'
import { ORCHESTRATION_GATE_METHODS } from './orchestration-gates'
import { resolveRunScope, runConsumerOf } from './orchestration-run-scope'
import {
  federatedSenderOf,
  relayFederatedControlMail
} from './orchestration-federated-control-mail'
import { ORCHESTRATION_RUN_METHODS } from './orchestration-runs'
import { ORCHESTRATION_WORKER_METHODS } from './orchestration-worker-methods'
import { ORCHESTRATION_FEDERATION_METHODS } from './orchestration-federation-methods'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import { recordTurnAcceptanceInBackground } from '../../orchestration/dispatch-turn-acceptance'
import {
  renewDispatchForLeadMail,
  renewDispatchForMemberAsk
} from '../../orchestration/dispatch-follow-up-renewal'
import { reopenSettledRemoteAttachmentForAsk } from '../../orchestration/remote-member-reopen'
import { holdBlockedAsk } from '../../orchestration/blocked-ask-panes'
import { acknowledgedCheckFields } from '../../orchestration/acked-unanswered-questions'
import {
  addressesRunHome,
  relaySettledRemoteMemberMail
} from '../../orchestration/settled-remote-member-mail'
import type { OrcaRuntimeService } from '../../orca-runtime'
import type { AgentTurnAcceptance } from '../../agent-composer-readiness'
import type { AgentPromptSubmitProbe } from '../../agent-prompt-submit-probe'
import type { RunRow } from '../../orchestration/types'
import {
  refuseRemoteMemberMail,
  standingRemoteMemberRefusal
} from '../../orchestration/remote-member-mail-refusal'
import { assertOrchestrationRecipient } from '../../orchestration/orchestration-recipient-check'
import { ORCHESTRATION_FEDERATION_LIFECYCLE_SETTLEMENT_PROTOCOL_VERSION } from '../../../../shared/protocol-version'

const TASK_STATUSES: TaskStatus[] = [
  'pending',
  'ready',
  'dispatched',
  'completed',
  'failed',
  'blocked'
]

function getLifecycleGroupRecipientError(type: 'worker_done' | 'heartbeat'): string {
  return `${type} messages belong to one exact Dispatch and cannot target a group address.`
}

function parseRemoteWorkerPayload(payload: string | undefined): Record<string, unknown> {
  if (!payload) {
    return {}
  }
  try {
    const parsed: unknown = JSON.parse(payload)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    throw new OrchestrationError('invalid_argument', 'Message payload must be valid JSON.')
  }
}

function isWorkerReportOutcome(value: unknown): value is 'succeeded' | 'failed' {
  return value === 'succeeded' || value === 'failed'
}

// Why: the CLI shows only this message, so it must name the flag and every allowed value.
function invalidFlagValue(flag: string, allowed: readonly string[]) {
  return (issue: { input?: unknown }) =>
    `--${flag}: '${String(issue.input)}' is not one of ${allowed.join('|')}`
}

const SendParams = z
  .object({
    to: OptionalString,
    subject: requiredString('Missing --subject'),
    from: OptionalString,
    body: OptionalString,
    type: z.enum(MESSAGE_TYPES, { error: invalidFlagValue('type', MESSAGE_TYPES) }).optional(),
    priority: z
      .enum(MESSAGE_PRIORITIES, { error: invalidFlagValue('priority', MESSAGE_PRIORITIES) })
      .optional(),
    threadId: OptionalString,
    payload: OptionalString,
    // Why: pane key is the remint-stable identity used to verify worker_done/heartbeat ownership; the from handle stays routing metadata.
    senderPaneKey: OptionalString,
    // Why: the launch token is the proof behind that pane key; without it the key is just a claim.
    senderLaunchToken: OptionalString,
    run: OptionalString,
    waitForLifecycleSettlement: OptionalBoolean,
    devMode: OptionalBoolean
  })
  .superRefine((params, ctx) => {
    if (
      (params.type !== 'worker_done' && params.type !== 'heartbeat') ||
      !params.to ||
      !isGroupAddress(params.to)
    ) {
      return
    }
    // Why: dispatch lifecycle messages are authority/liveness signals for one coordinator; fanout would create lifecycle mail in unrelated terminals.
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: getLifecycleGroupRecipientError(params.type),
      path: ['to']
    })
  })

const CheckParams = z
  .object({
    terminal: OptionalString,
    terminalPaneKey: OptionalString,
    unread: OptionalBoolean,
    peek: OptionalBoolean,
    // Why: `all` surfaces every message and skips mark-read; legacy encoding was the `{unread: false}` trick (design doc §3.2/§3.3).
    all: OptionalBoolean,
    types: OptionalString,
    format: OptionalBoolean,
    // Why: one-release RPC compatibility only; the public CLI uses --format because no terminal input is injected.
    inject: OptionalBoolean,
    ack: OptionalString,
    compatibilityAck: OptionalString,
    compatibilityQuestionAck: OptionalString,
    compatibilityCliCommand: z.enum(['orca', 'orca-ide', 'orca-dev']).optional(),
    run: OptionalString,
    wait: OptionalBoolean,
    timeoutMs: OptionalFiniteNumber
  })
  .superRefine((params, ctx) => {
    // Why: CLI encodes --peek as {peek:true, unread:false} for pre-peek runtimes, so that pair is one mode, not a conflict.
    const modes = [
      params.unread === true,
      params.peek === true,
      params.all === true || (params.unread === false && params.peek !== true)
    ].filter(Boolean)
    if (modes.length > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Choose at most one message read mode: --unread, --peek, or --all.'
      })
    }
  })

const ReplyParams = z.object({
  id: requiredString('Missing --id'),
  body: requiredString('Missing --body'),
  from: OptionalString,
  senderPaneKey: OptionalString,
  senderLaunchToken: OptionalString,
  run: OptionalString
})

const InboxParams = z.object({
  limit: OptionalFiniteNumber,
  // Why: filters the inbox to a handle so inbox and check --all give agreeing results (design doc §3.3).
  terminal: OptionalString,
  // Why (ORCA-858): a check names this exact read for a body its watch line cannot hold.
  id: OptionalString
})

const TaskCreateParams = z.object({
  spec: requiredString('Missing --spec'),
  taskTitle: OptionalString,
  displayName: OptionalString,
  deps: OptionalString,
  parent: OptionalString,
  callerTerminalHandle: OptionalString,
  run: OptionalString
})

const TaskListParams = z.object({
  status: z.enum(['pending', 'ready', 'dispatched', 'completed', 'failed', 'blocked']).optional(),
  ready: OptionalBoolean,
  // Why: server-side truncation keeps --brief cheap over SSH/relay instead of shipping full specs the CLI throws away.
  brief: OptionalBoolean,
  run: OptionalString,
  callerTerminalHandle: OptionalString
})

const TaskUpdateParams = z.object({
  id: requiredString('Missing --id'),
  status: z
    .unknown()
    .transform((v) => {
      if (typeof v === 'string' && TASK_STATUSES.includes(v as TaskStatus)) {
        return v as TaskStatus
      }
      return ''
    })
    .pipe(
      z.enum(['pending', 'ready', 'dispatched', 'completed', 'failed', 'blocked'], {
        message: 'Missing --status'
      })
    ),
  result: OptionalString,
  run: OptionalString,
  callerTerminalHandle: OptionalString
})

const DispatchParams = z.object({
  task: requiredString('Missing --task'),
  // Why: --to is optional so --dry-run can preview without a target; the handler enforces presence before any side-effecting work.
  to: OptionalString,
  from: OptionalString,
  inject: OptionalBoolean,
  dryRun: OptionalBoolean,
  returnPreamble: OptionalBoolean,
  devMode: OptionalBoolean,
  run: OptionalString
})

const DispatchShowParams = z.object({
  task: OptionalString,
  preamble: OptionalBoolean,
  from: OptionalString,
  devMode: OptionalBoolean
})

const AskParams = z
  .object({
    to: OptionalString,
    question: OptionalString,
    resume: OptionalString,
    options: OptionalString,
    timeoutMs: OptionalFiniteNumber,
    from: OptionalString,
    senderPaneKey: OptionalString,
    senderLaunchToken: OptionalString,
    run: OptionalString,
    compatibilityCliCommand: z.enum(['orca', 'orca-ide', 'orca-dev']).optional(),
    compatibilityWindowsCommand: z.enum(['orca', 'orca-ide']).optional()
  })
  .superRefine((params, ctx) => {
    if ((params.question ? 1 : 0) + (params.resume ? 1 : 0) !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Choose exactly one of --question or --resume.'
      })
    }
  })

const ResetParams = z
  .object({
    all: OptionalBoolean,
    tasks: OptionalBoolean,
    messages: OptionalBoolean
  })
  .superRefine((params, ctx) => {
    const selectedScopeCount = [params.all, params.tasks, params.messages].filter(
      (scope) => scope === true
    ).length
    if (selectedScopeCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Choose exactly one reset scope: --all, --tasks, or --messages.'
      })
    }
  })

function parseMessageTypes(rawTypes: string | undefined): MessageType[] | undefined {
  const types = rawTypes
    ?.split(',')
    .map((type) => type.trim())
    .filter(Boolean) as MessageType[] | undefined
  const invalidTypes = types?.filter((type) => !MESSAGE_TYPES.includes(type))
  if (invalidTypes && invalidTypes.length > 0) {
    throw new OrchestrationError('invalid_argument', `Invalid --types: ${invalidTypes.join(',')}`)
  }
  return types && types.length > 0 ? types : undefined
}

function resolveMessageRun(
  runtime: OrcaRuntimeService,
  params: {
    from?: string
    senderPaneKey?: string
    to?: string
    runId?: string
    payload?: string
  }
): { run: RunRow | undefined; dispatchId: string | undefined } {
  const db = runtime.getOrchestrationDb()
  let dispatchId: string | undefined
  if (params.payload) {
    try {
      const payload: unknown = JSON.parse(params.payload)
      if (
        payload &&
        typeof payload === 'object' &&
        !Array.isArray(payload) &&
        typeof (payload as { dispatchId?: unknown }).dispatchId === 'string'
      ) {
        dispatchId = (payload as { dispatchId: string }).dispatchId
      }
    } catch {
      // Lifecycle validation owns malformed payload errors; routing simply cannot derive a Dispatch.
    }
  }
  if (!dispatchId && params.to?.startsWith('dispatch:')) {
    dispatchId = params.to.slice('dispatch:'.length)
  }

  const dispatch = dispatchId
    ? db.getDispatchContextById(dispatchId)
    : params.from
      ? db.getActiveDispatchForIdentity(params.from, params.senderPaneKey)
      : undefined
  if (params.to?.startsWith('dispatch:') && !dispatch) {
    throw new OrchestrationError(
      'dispatch_not_found',
      `Dispatch ${dispatchId ?? ''} was not found.`
    )
  }
  const targetRunId = params.to?.startsWith('run:') ? params.to.slice('run:'.length) : undefined
  const resolvedRunId = params.runId ?? targetRunId ?? dispatch?.run_id
  let run = resolvedRunId ? db.getRun(resolvedRunId) : undefined

  if (!run && params.from) {
    const paneKey = params.senderPaneKey ?? runtime.getTerminalPaneKey(params.from)
    run = paneKey ? db.getCurrentRunForPane(paneKey) : undefined
  }
  if (!run && !resolvedRunId && params.from) {
    // Why (ORCA-726): a worker's trailing mail after its Dispatch settles belongs to that Run while
    // its coordinator is still bound.
    const latest = db.getLatestDispatchForIdentity(params.from, params.senderPaneKey)
    const latestRun = latest ? db.getRun(latest.run_id) : undefined
    if (latestRun && latestRun.legacy === 0 && latestRun.coordinator_handle) {
      run = latestRun
    }
  }
  if (
    !run &&
    !resolvedRunId &&
    params.to &&
    !params.to.includes(':') &&
    !isGroupAddress(params.to)
  ) {
    // Why: mail to a Run's coordinator is carried by that Run's Delivery, so it must be filed there.
    run = db.getRunCoordinatedBy(params.to)
  }
  if (resolvedRunId && (!run || run.legacy === 1)) {
    throw new OrchestrationError('run_not_found', `Run ${resolvedRunId} was not found.`)
  }
  if (run && targetRunId && targetRunId !== run.id) {
    throw new OrchestrationError('run_not_found', `Run ${targetRunId} was not found.`)
  }
  if (run && dispatch && dispatch.run_id !== run.id) {
    throw new OrchestrationError(
      'dispatch_run_mismatch',
      `Dispatch ${dispatch.id} belongs to Run ${dispatch.run_id}, not ${run.id}.`
    )
  }
  return { run, dispatchId: dispatch?.id ?? dispatchId }
}

// Why (ORCA-726): peer mail with no provable Run keeps its legacy home (push-on-idle still points
// the pane at it), but by name; insertMessage refuses an implicit one once state was adopted.
function messageRunIdOrLegacy(runId: string | undefined): string {
  return runId ?? ORCHESTRATION_LEGACY_RUN_ID
}

function legacyWorkerDeliveryContract(
  runtime: OrcaRuntimeService,
  runId: string | undefined,
  recipient: string
): 'legacy_direct' | undefined {
  if (!runId) {
    return undefined
  }
  if (!recipient.startsWith('dispatch:')) {
    return runtime
      .getOrchestrationDb()
      .resolveLegacyWorkerCandidate({ runId, terminalHandle: recipient })
      ? 'legacy_direct'
      : undefined
  }
  const dispatch = runtime
    .getOrchestrationDb()
    .getDispatchContextById(recipient.slice('dispatch:'.length))
  return dispatch?.run_id === runId &&
    dispatch.contract_version === LEGACY_CONTRACT_VERSION &&
    (dispatch.status === 'pending' || dispatch.status === 'dispatched')
    ? 'legacy_direct'
    : undefined
}

function interruptedAcknowledgedCheck(
  runId: string,
  acknowledged: string,
  reason: 'consumer_fenced' | 'outcome_unknown' | 'waiter_exists'
): Record<string, unknown> {
  return {
    runId,
    deliveryId: null,
    messages: [],
    count: 0,
    acknowledged,
    timedOut: false,
    cancelled: false,
    connectionLost: false,
    waitInterrupted: reason
  }
}

// Why: a remote member refused here has no other way to reach its lead (ORCA-857).
function authenticateRemoteAwareSender(
  runtime: OrcaRuntimeService,
  params: { from?: string; senderPaneKey?: string; senderLaunchToken?: string },
  type: string
): { handle: string; paneKey?: string } {
  try {
    return runtime.authenticateOrchestrationSender({
      claimedHandle: params.from,
      paneKey: params.senderPaneKey,
      launchToken: params.senderLaunchToken
    })
  } catch (error) {
    const db = runtime.getOrchestrationDb()
    const attachment =
      error instanceof Error &&
      error.message === 'orchestration_sender_unauthenticated' &&
      params.senderPaneKey &&
      type !== 'heartbeat'
        ? db.findActiveRemoteAttachmentForPane(params.senderPaneKey)
        : undefined
    if (!attachment) {
      throw error
    }
    throw refuseRemoteMemberMail(db, {
      dispatchId: attachment.dispatch_id,
      type,
      refusal: 'sender_unauthenticated'
    })
  }
}

function rejectFederatedExplicitTarget(
  db: OrchestrationDb,
  params: { to?: string; run?: string }
): void {
  // Why allow Run home: it is the lead handle the brief prints (ORCA-1345), or the lead's run id (ORCA-1463).
  if ((params.to || params.run) && !addressesRunHome(db, params)) {
    throw new OrchestrationError(
      'invalid_argument',
      'Federated Dispatch messages route to their Run home; omit --to and --run.'
    )
  }
}

export const ORCHESTRATION_METHODS: RpcMethod[] = [
  ...ORCHESTRATION_RUN_METHODS,
  ...ORCHESTRATION_WORKER_METHODS,
  ...ORCHESTRATION_FEDERATION_METHODS,
  defineMethod({
    name: 'orchestration.send',
    params: SendParams,
    handler: async (
      params,
      {
        runtime,
        orchestrationCapability,
        legacyCoordinatorRunId,
        revalidateLegacyCoordinator,
        orchestrationCompatibilityCallerAuthority,
        signal
      }
    ) => {
      const db = runtime.getOrchestrationDb()
      // Why: lifecycle authority starts with proof of the local sender pane, never its claimed handle.
      const sender = authenticateRemoteAwareSender(runtime, params, params.type ?? 'status')
      const from = sender.handle
      // Why keep the attested caller as well: hook identity survives a graph remount, where the
      // runtime can no longer resolve the pane from the handle alone. It is matched against the
      // authenticated handle, never a claimed one.
      const attestedCaller =
        orchestrationCompatibilityCallerAuthority?.terminalHandle === from
          ? orchestrationCompatibilityCallerAuthority
          : undefined
      const senderPaneKey = sender.paneKey ?? attestedCaller?.paneKey
      const remoteAttachment = senderPaneKey
        ? db.findActiveRemoteAttachmentForPane(senderPaneKey)
        : undefined
      if (remoteAttachment) {
        rejectFederatedExplicitTarget(db, params)
        const processIncarnation =
          attestedCaller?.processIncarnation ?? runtime.getTerminalProcessIncarnation(from)
        const authority = {
          dispatchId: remoteAttachment.dispatch_id,
          capability: orchestrationCapability,
          paneKey: senderPaneKey ?? null,
          processIncarnation
        }
        const refusal = db.verifyRemoteAttachmentAuthority(authority)
          ? null
          : standingRemoteMemberRefusal(
              db.diagnoseRemoteAttachmentAuthority(authority) ?? 'capability_mismatch',
              params.type ?? 'status'
            )
        if (refusal) {
          if (params.type === 'heartbeat') {
            logHeartbeatRejection(
              { from_handle: from, sender_pane_key: senderPaneKey ?? null },
              remoteAttachment.dispatch_id,
              refusal
            )
            throw new OrchestrationError(
              'dispatch_capability_invalid',
              'The remote Dispatch capability or exact worker process is invalid.'
            )
          }
          throw refuseRemoteMemberMail(db, {
            dispatchId: remoteAttachment.dispatch_id,
            type: params.type ?? 'status',
            refusal
          })
        }
        const type = (params.type ?? 'status') as MessageType
        const payload = parseRemoteWorkerPayload(params.payload)
        if (
          typeof payload.dispatchId === 'string' &&
          payload.dispatchId !== remoteAttachment.dispatch_id
        ) {
          throw new OrchestrationError(
            'dispatch_inactive',
            `Dispatch ${payload.dispatchId} is not the active remote Dispatch for this pane.`
          )
        }
        const outcome =
          type === 'worker_done' &&
          (payload.outcome === 'succeeded' || payload.outcome === 'failed')
            ? payload.outcome
            : undefined
        if (type === 'worker_done' && !outcome) {
          throw new OrchestrationError(
            'invalid_argument',
            'Remote worker_done requires outcome=succeeded|failed.'
          )
        }
        const supportsLifecycleSettlement =
          remoteAttachment.protocol_version >=
          ORCHESTRATION_FEDERATION_LIFECYCLE_SETTLEMENT_PROTOCOL_VERSION
        const relay = db.enqueueFederationRelay({
          dispatchId: remoteAttachment.dispatch_id,
          direction: 'to_home',
          kind: type,
          payload: JSON.stringify({
            from,
            subject: params.subject,
            body: params.body ?? '',
            type,
            priority: params.priority ?? 'normal',
            threadId: params.threadId ?? null,
            // Why (ORCA-1704): this host already proved the sender is this Dispatch's member, and
            // Run home refuses a report without its ids as incomplete.
            payload: outcome
              ? JSON.stringify({
                  ...payload,
                  taskId: payload.taskId ?? remoteAttachment.task_id,
                  dispatchId: remoteAttachment.dispatch_id
                })
              : (params.payload ?? null)
          }),
          ...(!supportsLifecycleSettlement && outcome ? { settleRemoteOutcome: outcome } : {})
        })
        const lifecycle =
          outcome && supportsLifecycleSettlement
            ? await waitForFederatedLifecycleSettlement(
                runtime,
                relay.dispatch_id,
                relay.sequence,
                {
                  timeoutMs: 30_000,
                  signal
                }
              )
            : outcome
              ? {
                  action: outcome === 'succeeded' ? ('completed' as const) : ('failed' as const),
                  authority: 'worker_server_legacy' as const
                }
              : undefined
        if (outcome && supportsLifecycleSettlement && !lifecycle) {
          // Why (ORCA-1762): a member cannot verify its Run home's Task, so name the step it can take.
          throw new OrchestrationError(
            'operation_unknown',
            `worker_done is queued on this host as ${relay.message_id}, but Run home did not confirm it within 30 s, so your lead may not have it yet. Do not send worker_done again: Run home collects the queued report once it reaches this host. Send the same text to your lead now with the escalation command in your brief (--type escalation --subject report).`
          )
        }
        return {
          relay: {
            messageId: relay.message_id,
            sequence: relay.sequence,
            dispatchId: relay.dispatch_id,
            destination: 'run_home',
            accepted: true
          },
          ...(lifecycle ? { lifecycle } : {})
        }
      }
      const settledRelay = senderPaneKey
        ? relaySettledRemoteMemberMail(
            db,
            {
              from,
              to: params.to,
              run: params.run,
              type: params.type ?? 'status',
              subject: params.subject,
              body: params.body,
              priority: params.priority,
              threadId: params.threadId,
              payload: params.payload
            },
            {
              paneKey: senderPaneKey,
              capability: orchestrationCapability,
              processIncarnation:
                attestedCaller?.processIncarnation ?? runtime.getTerminalProcessIncarnation(from),
              hasLocalDispatch: () =>
                db.getActiveDispatchForIdentity(from, senderPaneKey) !== undefined
            }
          )
        : undefined
      if (settledRelay) {
        return settledRelay
      }
      // Why (ORCA-976): a remote member's handle names no pane here, so plain mail would never be
      // delivered; its Dispatch relays the message to the member's host instead.
      const lifecycleMail = params.type === 'worker_done' || params.type === 'heartbeat'
      const remoteMember =
        params.to && !lifecycleMail ? db.findFederatedDispatchOnTerminal(params.to) : undefined
      const recipient = remoteMember ? `dispatch:${remoteMember.dispatch_id}` : params.to
      const routing = resolveMessageRun(runtime, {
        from,
        senderPaneKey,
        to: recipient,
        runId: params.run,
        payload: params.payload
      })
      if (
        params.type === 'worker_done' &&
        !isWorkerReportOutcome(parseRemoteWorkerPayload(params.payload).outcome)
      ) {
        throw new OrchestrationError(
          'invalid_argument',
          'worker_done requires outcome=succeeded|failed for a current Dispatch.'
        )
      }
      if (recipient?.startsWith('task:')) {
        throw new OrchestrationError(
          'invalid_argument',
          'Task recipients are intentionally unsupported; use run:<id> or dispatch:<id>.'
        )
      }
      let to = recipient
      if (
        routing.run &&
        (!to ||
          ((params.type === 'worker_done' || params.type === 'heartbeat') && routing.dispatchId))
      ) {
        to = `run:${routing.run.id}`
      }
      if (!to) {
        throw new OrchestrationError(
          'run_required',
          'No recipient or active Dispatch Run could be resolved. No effects were applied.',
          orchestrationSkillRecoveryData()
        )
      }

      if (!isGroupAddress(to)) {
        const federatedDispatchId = routing.dispatchId
        const federatedTarget =
          federatedDispatchId && to === `dispatch:${federatedDispatchId}`
            ? db.getFederatedDispatch(federatedDispatchId)
            : undefined
        if (federatedTarget) {
          return relayFederatedControlMail(
            runtime,
            db,
            federatedTarget,
            {
              from,
              subject: params.subject,
              body: params.body ?? '',
              type: (params.type ?? 'status') as MessageType,
              priority: (params.priority ?? 'normal') as MessagePriority,
              threadId: params.threadId ?? null,
              payload: params.payload ?? null
            },
            { runId: routing.run?.id, beforeEnqueue: revalidateLegacyCoordinator }
          )
        }
        assertOrchestrationRecipient(runtime, db, to)
        // Point-to-point — existing single-recipient behavior
        const contractRunId = routing.run?.id ?? legacyCoordinatorRunId
        revalidateLegacyCoordinator?.()
        const msg = db.insertMessage({
          from,
          to,
          subject: params.subject,
          body: params.body,
          type: params.type as MessageType,
          priority: params.priority as MessagePriority,
          threadId: params.threadId,
          payload: params.payload,
          senderPaneKey,
          runId: messageRunIdOrLegacy(contractRunId),
          deliveryContract: legacyWorkerDeliveryContract(runtime, contractRunId, to)
        })
        const dispatch = routing.dispatchId
          ? db.getDispatchContextById(routing.dispatchId)
          : undefined
        // Why (ORCA-191): an escalation from the assignee pane already proves the
        // preamble arrived, so it disarms the first-signal deadline the same way
        // a heartbeat does — otherwise a worker that escalated first would be
        // failed for never having sent a periodic beat.
        if (msg.type === 'escalation' && dispatch && hasLifecycleAuthority(dispatch, msg)) {
          db.recordDispatchLifecycleSignal(dispatch.id, msg.created_at)
        }
        // Why (ORCA-677): a loop that outlived its terminal still presents the pane key, so the
        // beat must also come from the pane's live process — checked before the ORCA-299 reopen.
        const deadSender =
          msg.type === 'heartbeat' && dispatch && hasLifecycleAuthority(dispatch, msg)
            ? describeDeadHeartbeatSender(
                dispatch.process_incarnation,
                attestedCaller?.processIncarnation ??
                  runtime.getTerminalProcessIncarnation(
                    // Why: the pane outranks the claimed handle, which a remint leaves stale.
                    (senderPaneKey
                      ? runtime.getAgentStatusTerminalHandleForPaneKey(senderPaneKey)
                      : null) ?? from
                  )
              )
            : null
        if (dispatch && deadSender) {
          return rejectHeartbeatQuietly(db, msg, dispatch.id, {
            action: 'rejected',
            code: 'sender_not_assignee',
            reason: `heartbeat not recorded: ${deadSender}`
          })
        }
        // Why (ORCA-299): the first-signal expiry revokes the capability, and the
        // check below rejects every heartbeat and worker_done while that is set —
        // so the reopen has to land *before* it, or a live worker refuting the
        // verdict never reaches reconciliation at all. Reconciliation still owns
        // the decision; this only lets the message get there. The guard is not
        // widened: reopening requires the inference marker and the assignee's own
        // pane, both checked inside.
        if (
          (msg.type === 'worker_done' || msg.type === 'heartbeat') &&
          dispatch &&
          dispatch.capability_revoked_at &&
          hasLifecycleAuthority(dispatch, msg) &&
          db.isDispatchFailedByInference(dispatch.id)
        ) {
          db.reopenDispatchFailedByInference({
            dispatchId: dispatch.id,
            reason: `Reopened by ${msg.type} from ${msg.from_handle}: the worker refuted the first-signal deadline.`
          })
        }
        const capabilityDispatch =
          dispatch && dispatch.capability_revoked_at
            ? (db.getDispatchContextById(dispatch.id) ?? dispatch)
            : dispatch
        if (
          (msg.type === 'worker_done' || msg.type === 'heartbeat') &&
          capabilityDispatch?.capability_hash
        ) {
          const authority = db.verifyDispatchCapability({
            dispatchId: capabilityDispatch.id,
            capability: orchestrationCapability,
            paneKey: senderPaneKey,
            processIncarnation:
              attestedCaller?.processIncarnation ??
              runtime.getTerminalProcessIncarnation(from) ??
              undefined
          })
          if (!authority.valid) {
            const rejection =
              db.convertLifecycleMessageToRejection(
                msg.id,
                'dispatch_capability_invalid',
                authority.reason
              ) ?? msg
            if (msg.type === 'heartbeat') {
              logHeartbeatRejection(msg, capabilityDispatch.id, authority.reason)
            }
            runtime.notifyMessageArrived(to, rejection.type)
            return {
              message: rejection,
              lifecycle: {
                action: 'rejected',
                code: 'dispatch_capability_invalid',
                reason: authority.reason
              }
            }
          }
        }
        // Why: reconcile releases the dispatch lock before waking recipients, else a woken coordinator re-dispatches while the lock is still held.
        if (msg.type === 'worker_done' || msg.type === 'heartbeat') {
          const reconciled = reconcileLifecycleMessage(db, msg)
          // Why: a suppressed message is already read, so skip the notify that would wake a check --wait waiter to an empty result.
          if (reconciled.action === 'suppressed') {
            return { message: msg }
          }
          if (reconciled.action === 'rejected') {
            const rejection = db.getMessageById(msg.id) ?? msg
            if (msg.type === 'heartbeat') {
              logHeartbeatRejection(msg, routing.dispatchId, reconciled.reason)
            }
            // Why: a rejection reconcile already archived (inactive dispatch) has nothing to wake a waiter for.
            if (!rejection.read) {
              runtime.notifyMessageArrived(to, rejection.type)
            }
            return { message: rejection, lifecycle: reconciled }
          }
          runtime.notifyMessageArrived(to, msg.type)
          if (reconciled.action === 'completed' || reconciled.action === 'failed') {
            runtime.checkWorkerReportEvidence(reconciled.dispatchId, msg.id)
          }
          return msg.type === 'worker_done'
            ? { message: msg, lifecycle: reconciled }
            : { message: msg }
        }
        if (!to.includes(':')) {
          try {
            renewDispatchForLeadMail(db, {
              type: msg.type,
              sender: { handle: from, paneKey: senderPaneKey },
              recipient: {
                handle: to,
                paneKey: runtime.getTerminalPaneKey(to) ?? undefined,
                processIncarnation: runtime.getTerminalProcessIncarnation(to)
              }
            })
          } catch (error) {
            // Why: the mail is already stored; a failed renewal must not report it as unsent.
            console.warn('[orchestration] lead mail dispatch renewal failed', { error })
          }
        }
        runtime.notifyMessageArrived(to, msg.type)
        runtime.copyGameMemberMentions(msg)
        return { message: msg }
      }

      const groupRunId = routing.run?.id ?? legacyCoordinatorRunId
      // Why: fan out one message per recipient (independent read-tracking) but share a thread_id for correlation (Section 4.5).
      const { terminals } = await runtime.listTerminals(undefined, undefined, {
        includeVisualLayouts: false
      })
      const handles = resolveGroupAddress(to, from, terminals, (handle: string) =>
        runtime.getAgentStatusForHandle(handle)
      )

      if (handles.length === 0) {
        throw new Error(`No recipients resolved for group address: ${to}`)
      }

      revalidateLegacyCoordinator?.()
      const threadId = params.threadId ?? `thread_${Date.now()}`
      const messages = handles.map((handle) =>
        db.insertMessage({
          from,
          to: handle,
          subject: params.subject,
          body: params.body,
          type: params.type as MessageType,
          priority: params.priority as MessagePriority,
          threadId,
          payload: params.payload,
          senderPaneKey,
          runId: messageRunIdOrLegacy(groupRunId),
          deliveryContract: legacyWorkerDeliveryContract(runtime, groupRunId, handle)
        })
      )
      for (const message of messages) {
        runtime.notifyMessageArrived(message.to_handle, message.type)
      }

      return { messages, recipients: handles.length }
    }
  }),

  defineMethod({
    name: 'orchestration.check',
    params: CheckParams,
    handler: async (
      params,
      {
        orchestrationCompatibilityEvidence,
        runtime,
        signal,
        legacyCoordinatorRunId,
        revalidateLegacyCoordinator,
        recordMutationReceipt
      }
    ) => {
      const db = runtime.getOrchestrationDb()
      const handle = params.terminal ?? 'unknown'
      const typeFilter = parseMessageTypes(params.types)

      // Why: a live runtime handle is authoritative; pane metadata is only the restart fallback.
      const paneKey = runtime.getTerminalPaneKey(handle) ?? params.terminalPaneKey
      const boundRun = paneKey ? db.getCurrentRunForPane(paneKey) : undefined
      if (params.run || boundRun) {
        const run = resolveRunScope(runtime, {
          runId: params.run,
          callerTerminalHandle: handle,
          callerPaneKey: paneKey ?? undefined,
          requireCurrentConsumer: true,
          legacyCoordinatorRunId,
          callerEvidence: orchestrationCompatibilityEvidence
        })
        const generation = run.consumer_generation
        const address = `run:${run.id}`
        const callerPaneKey = runtime.getTerminalPaneKey(handle)
        // Why equivalent, not equal (ORCA-1482): a pane that moved tabs keeps its leaf, and mail to
        // the lead's own handle is still the lead's.
        const terminalHandle =
          callerPaneKey &&
          run.coordinator_pane_key &&
          isEquivalentPaneKey(callerPaneKey, run.coordinator_pane_key)
            ? handle
            : undefined
        runtime.ensureOrchestrationFederationRelay(run.id)
        // Why (ORCA-191): re-arms the scan after a runtime restart — the first
        // consumer poll rebuilds the timer from the armed rows in the DB.
        runtime.ensureOrchestrationDispatchDeadlineMonitor()

        const acknowledged = params.ack
          ? db.acknowledgeRunDelivery({
              runId: run.id,
              consumerGeneration: generation,
              deliveryId: params.ack
            })
          : undefined
        if (acknowledged) {
          recordMutationReceipt?.(
            interruptedAcknowledgedCheck(run.id, acknowledged.delivery.id, 'outcome_unknown')
          )
        }
        // Why read at return: a --wait can outlast the ack, and a question answered meanwhile no longer blocks.
        const ackFields = () => acknowledgedCheckFields(db, acknowledged)
        if (params.peek || params.all || params.unread === false) {
          const history = db.getRunMailboxHistory(run.id, 100, typeFilter, terminalHandle)
          const messages =
            params.all || (params.unread === false && !params.peek)
              ? history
              : history.filter((message) => message.read === 0)
          const result = {
            messages,
            count: messages.length,
            ...ackFields()
          }
          if (params.format || params.inject) {
            return {
              ...result,
              formatted: messages.map(formatMessageBanner).join('\n\n'),
              runId: run.id
            }
          }
          return { ...result, runId: run.id }
        }

        const readDelivery = (wakeTypes?: MessageType[]) =>
          db.getOrCreateRunDelivery({
            runId: run.id,
            consumerGeneration: generation,
            terminalHandle,
            wakeTypes,
            keepHeartbeats: typeFilter?.includes('heartbeat') === true
          })
        // Why: the pointer skips a batch handed to this pty, so a watch's delivery does not also wake the lead (ORCA-746 T6b).
        const recordHandedOut = (batch: { messages: { id: string }[] } | undefined): void => {
          const ptyId = paneKey ? runtime.getPtyIdForPaneKey(paneKey) : null
          if (ptyId && batch) {
            runtime.recordHandedOutMessages(
              ptyId,
              batch.messages.map((message) => message.id)
            )
          }
        }
        // Why: a new lead gets one line for its predecessor's settled backlog, not the backlog (ORCA-824).
        const retired = db.retireSettledRunMail(run.id)
        const retiredNotice =
          retired.length > 0 ? { retired: await runtime.summarizeRetiredRunMail(retired) } : {}
        let current = readDelivery(params.wait ? typeFilter : undefined)
        if (current) {
          recordHandedOut(current)
          return {
            runId: run.id,
            deliveryId: current.delivery.id,
            messages: current.messages,
            count: current.messages.length,
            replayed: current.replayed,
            ...ackFields(),
            timedOut: false,
            cancelled: false,
            connectionLost: false,
            ...retiredNotice,
            ...(params.format || params.inject
              ? { formatted: current.messages.map(formatMessageBanner).join('\n\n') }
              : {})
          }
        }
        // Why a retired notice ends a wait: a background watch would otherwise hold the line for its whole window.
        if (!params.wait || retired.length > 0) {
          return {
            runId: run.id,
            deliveryId: null,
            messages: [],
            count: 0,
            ...ackFields(),
            timedOut: false,
            cancelled: false,
            connectionLost: false,
            ...retiredNotice
          }
        }

        const waitResult = await runtime.waitForMessage(address, {
          typeFilter: typeFilter as string[] | undefined,
          timeoutMs: params.timeoutMs ?? undefined,
          signal,
          exclusive: true,
          wakesOutsideTypeFilter: () => db.hasUnreadOutsideMemberRunMail(run.id, terminalHandle)
        })
        try {
          revalidateLegacyCoordinator?.()
        } catch (error) {
          if (!acknowledged) {
            throw error
          }
          return interruptedAcknowledgedCheck(run.id, acknowledged.delivery.id, 'consumer_fenced')
        }
        const latestRun = db.getRun(run.id)
        if (!latestRun || latestRun.consumer_generation !== generation) {
          if (acknowledged) {
            return interruptedAcknowledgedCheck(run.id, acknowledged.delivery.id, 'consumer_fenced')
          }
          throw new OrchestrationError(
            'consumer_fenced',
            'This mailbox consumer was replaced while waiting.'
          )
        }
        if (waitResult === 'waiter_exists') {
          if (acknowledged) {
            return interruptedAcknowledgedCheck(run.id, acknowledged.delivery.id, 'waiter_exists')
          }
          throw new OrchestrationError(
            'waiter_exists',
            `Run ${run.id} already has an active actionable waiter.`
          )
        }
        if (waitResult === 'timed_out') {
          return {
            runId: run.id,
            deliveryId: null,
            messages: [],
            count: 0,
            ...ackFields(),
            timedOut: true,
            cancelled: false,
            connectionLost: false
          }
        }
        if (waitResult === 'cancelled') {
          return {
            runId: run.id,
            deliveryId: null,
            messages: [],
            count: 0,
            ...ackFields(),
            timedOut: false,
            cancelled: true,
            connectionLost: signal?.aborted === true
          }
        }

        current = readDelivery(typeFilter)
        recordHandedOut(current)
        return {
          runId: run.id,
          deliveryId: current?.delivery.id ?? null,
          messages: current?.messages ?? [],
          count: current?.messages.length ?? 0,
          replayed: current?.replayed ?? false,
          ...ackFields(),
          timedOut: false,
          cancelled: false,
          connectionLost: false,
          ...(params.format && current
            ? { formatted: current.messages.map(formatMessageBanner).join('\n\n') }
            : {})
        }
      }

      const activeDispatch = db.getActiveDispatchForIdentity(handle, paneKey ?? undefined)
      const paneRemoteAttachment =
        !activeDispatch && paneKey ? db.findRemoteMailboxAttachmentForPane(paneKey) : undefined
      const remoteProcessCurrent =
        paneRemoteAttachment !== undefined &&
        db.isRemoteAttachmentProcessCurrent({
          dispatchId: paneRemoteAttachment.dispatch_id,
          paneKey: paneKey ?? null,
          processIncarnation: runtime.getTerminalProcessIncarnation(handle)
        })
      if (
        paneRemoteAttachment &&
        !remoteProcessCurrent &&
        (paneRemoteAttachment.state === 'starting' || paneRemoteAttachment.state === 'ready')
      ) {
        throw new OrchestrationError(
          'dispatch_inactive',
          `Dispatch ${paneRemoteAttachment.dispatch_id} is no longer attached to this worker process.`
        )
      }
      // Why: a settled Dispatch's mail belongs only to the agent process that settled it.
      const remoteAttachment = remoteProcessCurrent ? paneRemoteAttachment : undefined
      const workerMailbox = activeDispatch
        ? { dispatchId: activeDispatch.id, runId: activeDispatch.run_id }
        : remoteAttachment
          ? { dispatchId: remoteAttachment.dispatch_id, runId: undefined }
          : undefined
      if (workerMailbox) {
        const address = `dispatch:${workerMailbox.dispatchId}`
        const ownsTerminalMail =
          activeDispatch?.assignee_handle === handle ||
          (remoteAttachment !== undefined && runtime.getTerminalPaneKey(handle) === paneKey)
        const addresses = ownsTerminalMail ? [address, handle] : [address]
        const showAll = params.all === true || (params.unread === false && params.peek !== true)
        const readMessages = () =>
          addresses
            .flatMap((recipient) =>
              showAll
                ? db.getAllMessagesForHandle(recipient, 100, typeFilter)
                : db.getUnreadMessages(recipient, typeFilter)
            )
            .sort((a, b) => (showAll ? b.sequence - a.sequence : a.sequence - b.sequence))
        const messages = readMessages()
        if (!showAll && params.peek !== true && messages.length > 0) {
          db.markAsRead(messages.map((message) => message.id))
        }
        if (messages.length > 0 || !params.wait) {
          return {
            ...(workerMailbox.runId ? { runId: workerMailbox.runId } : {}),
            dispatchId: workerMailbox.dispatchId,
            messages,
            count: messages.length,
            ...(params.format || params.inject
              ? { formatted: messages.map(formatMessageBanner).join('\n\n') }
              : {})
          }
        }
        const waitResult = await runtime.waitForMessage(address, {
          typeFilter: typeFilter as string[] | undefined,
          timeoutMs: params.timeoutMs ?? undefined,
          signal
        })
        if (waitResult === 'timed_out' || waitResult === 'cancelled') {
          return {
            ...(workerMailbox.runId ? { runId: workerMailbox.runId } : {}),
            dispatchId: workerMailbox.dispatchId,
            messages: [],
            count: 0,
            timedOut: waitResult === 'timed_out',
            cancelled: waitResult === 'cancelled',
            connectionLost: waitResult === 'cancelled' && signal?.aborted === true
          }
        }
        const arrived = readMessages()
        db.markAsRead(arrived.map((message) => message.id))
        return {
          ...(workerMailbox.runId ? { runId: workerMailbox.runId } : {}),
          dispatchId: workerMailbox.dispatchId,
          messages: arrived,
          count: arrived.length,
          ...(params.format || params.inject
            ? { formatted: arrived.map(formatMessageBanner).join('\n\n') }
            : {})
        }
      }

      // Why: unread:false is honored for one release as a compat shim so in-flight callers don't break (design doc §5).
      const showAll = params.all === true || (params.unread === false && params.peek !== true)
      const consumeUnread = !showAll && params.peek !== true

      const readAndReturn = () => {
        const messages = showAll
          ? db.getAllMessagesForHandle(handle, undefined, typeFilter)
          : db.getUnreadMessages(handle, typeFilter)

        if (
          consumeUnread &&
          messages.some((message) => message.run_id === ORCHESTRATION_LEGACY_RUN_ID)
        ) {
          throw new OrchestrationError(
            'legacy_read_only',
            'Legacy orchestration messages are inspect-only; use --peek or --all. No acknowledgment was applied.',
            { effectsApplied: false }
          )
        }

        let visibleMessages = messages
        if (consumeUnread && messages.length > 0) {
          // Why: unread check is an authoritative read path for worker_done/heartbeat, so reconcile lifecycle messages here too.
          visibleMessages = messages.map((message) => {
            const reconciled = reconcileLifecycleMessage(db, message)
            return reconciled.action === 'rejected'
              ? (db.getMessageById(message.id) ?? message)
              : message
          })
          db.markAsRead(messages.map((m) => m.id))
        }

        if (params.format || params.inject) {
          const formatted = visibleMessages.map(formatMessageBanner).join('\n\n')
          return { messages: visibleMessages, formatted, count: visibleMessages.length }
        }

        return { messages: visibleMessages, count: visibleMessages.length }
      }

      if (signal?.aborted) {
        return { messages: [], count: 0 }
      }
      const result = readAndReturn()
      if (result.count > 0 || !params.wait) {
        return result
      }

      // Why: signal aborts this waiter when the client socket closes, freeing the long-poll slot immediately rather than after timeoutMs (design doc §3.1).
      await runtime.waitForMessage(handle, {
        typeFilter: typeFilter as string[] | undefined,
        timeoutMs: params.timeoutMs ?? undefined,
        signal
      })
      if (signal?.aborted) {
        return { messages: [], count: 0 }
      }
      return readAndReturn()
    }
  }),

  defineMethod({
    name: 'orchestration.reply',
    params: ReplyParams,
    handler: async (
      params,
      { orchestrationCompatibilityEvidence, runtime, legacyCoordinatorRunId }
    ) => {
      const db = runtime.getOrchestrationDb()
      const original = db.getMessageById(params.id)
      if (!original) {
        throw new Error(`Message not found: ${params.id}`)
      }
      if (
        legacyCoordinatorRunId &&
        (original.run_id !== legacyCoordinatorRunId ||
          (params.run !== undefined && params.run !== legacyCoordinatorRunId))
      ) {
        throw new OrchestrationError(
          'request_mismatch',
          `Message ${params.id} does not belong to this adopted Run.`,
          { effectsApplied: false }
        )
      }
      if (
        original.run_id === ORCHESTRATION_LEGACY_RUN_ID ||
        original.delivery_contract === 'legacy_direct' ||
        original.delivery_contract === 'audit_only'
      ) {
        throw new OrchestrationError(
          'legacy_read_only',
          'Legacy orchestration messages are inspect-only; no reply was applied.',
          { effectsApplied: false }
        )
      }

      const sender = runtime.authenticateOrchestrationSender({
        claimedHandle: params.from,
        paneKey: params.senderPaneKey,
        launchToken: params.senderLaunchToken
      })
      const question = db.getQuestion(params.id)
      if (question) {
        const run = resolveRunScope(runtime, {
          runId: params.run ?? question.run_id,
          callerTerminalHandle: sender.handle,
          requireCurrentConsumer: true,
          legacyCoordinatorRunId,
          callerEvidence: orchestrationCompatibilityEvidence
        })
        const answered = db.answerQuestion({
          messageId: question.message_id,
          runId: run.id,
          consumerGeneration: run.consumer_generation,
          body: params.body
        })
        const federated = db.getFederatedDispatch(question.dispatch_id)
        if (federated) {
          db.enqueueFederationRelay({
            dispatchId: question.dispatch_id,
            direction: 'to_worker',
            kind: 'reply',
            payload: JSON.stringify({
              questionId: question.message_id,
              answerMessageId: answered.message.id,
              body: params.body
            })
          })
          runtime.ensureOrchestrationFederationRelay(run.id)
        } else {
          runtime.notifyMessageArrived(`dispatch:${question.dispatch_id}`, 'status')
        }
        return {
          message: answered.message,
          question: answered.question,
          duplicate: answered.duplicate
        }
      }

      // Why: only the pane the message was addressed to may answer it. Comparing pane keys as well
      // as handles keeps the real recipient able to reply after its handle is reminted.
      const recipientPaneKey = runtime.getTerminalPaneKey(original.to_handle)
      // Why: a shell with none of Orca's terminal env vars resolves to no identity at all; answering
      // as the addressed recipient (the pre-authentication default) beats refusing its reply.
      const identityless = sender.handle === 'unknown' && !sender.paneKey
      // Why (ORCA-1267): a Run's mailbox has no pane, so its current consumer answers for it.
      const runConsumer =
        !identityless && original.to_handle.startsWith('run:')
          ? runConsumerOf(runtime, original.to_handle.slice('run:'.length), sender, {
              legacyCoordinatorRunId,
              callerEvidence: orchestrationCompatibilityEvidence
            })
          : undefined
      const from = identityless || runConsumer ? original.to_handle : sender.handle
      const federated = federatedSenderOf(db, original.from_handle)
      if (identityless && federated) {
        throw new OrchestrationError(
          'orchestration_sender_unauthenticated',
          `Message ${original.id} came from a member on ${federated.environment_name}; a reply from a shell with no Orca identity cannot reach its host, so none was saved. Reply from the lead's terminal, or pass --from <the lead's terminal handle>.`,
          { effectsApplied: false }
        )
      }
      if (
        !identityless &&
        !runConsumer &&
        sender.handle !== original.to_handle &&
        (!recipientPaneKey || recipientPaneKey !== sender.paneKey)
      ) {
        throw new Error('orchestration_sender_identity_mismatch')
      }

      const threadId = original.thread_id ?? original.id
      // Why (ORCA-1267): a remote member's mail is imported as from dispatch:<id>; a reply written
      // only at home never reaches its host, so relay it first and record it only once queued.
      // A reply is no work order: a settled or released member is not reopened, so its reply is
      // kept at home; a starting one's waits on the relay until it is ready (ORCA-1344).
      const memberState = federated && db.getWorkerDispatch(federated.dispatch_id)?.state
      const live = federated && (memberState === 'ready' || memberState === 'starting')
      const relayed = live
        ? await relayFederatedControlMail(
            runtime,
            db,
            federated,
            {
              from,
              subject: `Re: ${original.subject}`,
              body: params.body,
              type: 'status',
              priority: 'normal',
              threadId,
              payload: null
            },
            { runId: runConsumer?.id }
          )
        : undefined

      const reply = db.insertReplyAndMarkRead(original.id, {
        from,
        to: original.from_handle,
        subject: `Re: ${original.subject}`,
        body: params.body,
        threadId,
        senderPaneKey: sender.paneKey,
        runId: original.run_id,
        replyTo: original.id
      })

      if (relayed) {
        return { message: reply, ...relayed }
      }
      if (federated) {
        return { message: reply, homeOnly: { dispatchId: federated.dispatch_id } }
      }
      runtime.notifyMessageArrived(original.from_handle, reply.type)
      runtime.copyGameMemberMentions(reply)
      return { message: reply }
    }
  }),

  defineMethod({
    name: 'orchestration.inbox',
    params: InboxParams,
    handler: (params, { runtime }) => {
      const db = runtime.getOrchestrationDb()
      if (params.id) {
        const message = db.getMessageById(params.id)
        const messages =
          message && (!params.terminal || message.to_handle === params.terminal) ? [message] : []
        return { messages, count: messages.length }
      }
      // Why: stale/unknown handles return empty rather than error — historical rows survive handle deletion (design doc §3.3).
      const messages = params.terminal
        ? db.getAllMessagesForHandle(params.terminal, params.limit)
        : db.getInbox(params.limit)
      return { messages, count: messages.length }
    }
  }),

  defineMethod({
    name: 'orchestration.taskCreate',
    params: TaskCreateParams,
    handler: (params, { orchestrationCompatibilityEvidence, runtime, legacyCoordinatorRunId }) => {
      const db = runtime.getOrchestrationDb()
      let deps: string[] | undefined
      if (params.deps) {
        try {
          const parsed = JSON.parse(params.deps)
          if (!Array.isArray(parsed) || !parsed.every((d) => typeof d === 'string')) {
            throw new Error('not an array of strings')
          }
          deps = parsed
        } catch {
          throw new Error('Invalid --deps: must be a JSON array of task IDs')
        }
      }
      const run = resolveRunScope(runtime, {
        runId: params.run,
        callerTerminalHandle: params.callerTerminalHandle,
        requireCurrentConsumer: true,
        legacyCoordinatorRunId,
        callerEvidence: orchestrationCompatibilityEvidence
      })
      const creatorAuthority = params.callerTerminalHandle
        ? runtime.getOrchestrationDispatchAuthority(params.callerTerminalHandle)
        : null
      const task = db.createTask({
        spec: params.spec,
        taskTitle: params.taskTitle,
        displayName: params.displayName,
        deps,
        parentId: params.parent,
        createdByTerminalHandle: params.callerTerminalHandle,
        ...(creatorAuthority?.paneKey && creatorAuthority.processIncarnation
          ? {
              createdByPaneKey: creatorAuthority.paneKey,
              createdByProcessIncarnation: creatorAuthority.processIncarnation,
              createdByRunGeneration: run.consumer_generation
            }
          : {}),
        runId: run.id
      })
      return { task }
    }
  }),

  defineMethod({
    name: 'orchestration.taskList',
    params: TaskListParams,
    handler: (params, { orchestrationCompatibilityEvidence, runtime, legacyCoordinatorRunId }) => {
      const db = runtime.getOrchestrationDb()
      const explicitRun = params.run ? db.getRun(params.run) : undefined
      const run =
        explicitRun?.legacy === 1
          ? explicitRun
          : resolveRunScope(runtime, {
              runId: params.run,
              callerTerminalHandle: params.callerTerminalHandle,
              requireCurrentConsumer: params.run === undefined,
              legacyCoordinatorRunId,
              callerEvidence: orchestrationCompatibilityEvidence
            })
      // Why: listTasksWithDispatch adds assignee_handle + dispatch_id (NULL for non-dispatched), so legacy-shape consumers are unaffected.
      const joined = db.listTasksWithDispatch({
        status: params.status as TaskStatus,
        ready: params.ready,
        runId: run.id
      })
      const tasks = joined.map((row) => {
        const { assignee_handle, dispatch_id, ...base } = row
        if (base.status === 'dispatched') {
          return { ...base, assignee_handle, dispatch_id }
        }
        return base
      })
      return {
        runId: run.id,
        legacyReadOnly: run.legacy === 1,
        tasks: params.brief ? abbreviateOrchestrationTasks(tasks) : tasks,
        count: tasks.length
      }
    }
  }),

  defineMethod({
    name: 'orchestration.taskUpdate',
    params: TaskUpdateParams,
    handler: (params, { orchestrationCompatibilityEvidence, runtime, legacyCoordinatorRunId }) => {
      const db = runtime.getOrchestrationDb()
      const run = resolveRunScope(runtime, {
        runId: params.run,
        callerTerminalHandle: params.callerTerminalHandle,
        requireCurrentConsumer: true,
        legacyCoordinatorRunId,
        callerEvidence: orchestrationCompatibilityEvidence
      })
      const existing = db.getTask(params.id)
      if (!existing || existing.run_id !== run.id) {
        throw new OrchestrationError(
          'task_not_found',
          `Task ${params.id} was not found in Run ${run.id}.`
        )
      }
      const task = db.updateTaskStatus(params.id, params.status, params.result)
      if (!task) {
        throw new Error(`Task not found: ${params.id}`)
      }
      return { task }
    }
  }),

  defineMethod({
    name: 'orchestration.dispatch',
    params: DispatchParams,
    handler: async (
      params,
      {
        orchestrationCompatibilityEvidence,
        runtime,
        legacyCoordinatorRunId,
        revalidateLegacyCoordinator
      }
    ) => {
      const db = runtime.getOrchestrationDb()
      const task = db.getTask(params.task)
      if (!task) {
        throw new Error(`Task not found: ${params.task}`)
      }
      const run = resolveRunScope(runtime, {
        runId: params.run,
        callerTerminalHandle: params.from,
        requireCurrentConsumer: true,
        legacyCoordinatorRunId,
        callerEvidence: orchestrationCompatibilityEvidence
      })
      if (task.run_id !== run.id) {
        throw new OrchestrationError(
          'task_not_found',
          `Task ${task.id} was not found in Run ${run.id}.`
        )
      }

      // Why: dry-run previews the preamble without mutating state, so it skips the ready-status check and uses a placeholder dispatchId.
      if (params.dryRun) {
        const preamble = buildDispatchPreamble({
          taskId: task.id,
          dispatchId: 'ctx_dryrun',
          taskSpec: task.spec,
          coordinatorHandle: params.from ?? 'coordinator',
          workerHandle: params.to ?? 'worker',
          devMode: params.devMode,
          ...(params.to
            ? { cliCommand: runtime.getTerminalOrchestrationCliCommand(params.to) }
            : {})
        })
        return { dispatch: null, injected: false, dryRun: true, preamble }
      }

      if (!params.to) {
        throw new Error('Missing --to')
      }
      const to = params.to

      if (task.status !== 'ready') {
        throw new Error(`Task ${params.task} is ${task.status}; only ready tasks can be dispatched`)
      }

      // Why: injecting the preamble into a bare shell dumps it as shell commands (gibberish), so require a detected agent first.
      if (params.inject) {
        const hasAgent = await runtime.isTerminalRunningAgent(to)
        if (!hasAgent) {
          throw new Error(
            `Cannot dispatch --inject to terminal ${to}: no recognized agent detected. ` +
              'Start an agent CLI (e.g. claude, codex, gemini, droid, cursor) in the terminal first, ' +
              'or dispatch without --inject and send the prompt manually.'
          )
        }
        // Why (#10666): the preamble is delivered as terminal input terminated by Enter. A pane
        // parked on an interactive prompt (directory trust, permission, upgrade notice) consumes
        // that Enter to answer the prompt — granting the decision as a side effect of task
        // delivery — and swallows the TASK body, so the task stays dispatched forever with no error
        // anywhere. Refuse before createDispatchContext so no dispatch row is created; the
        // renderer's send path already gates on this readiness signal and dispatch must not be weaker.
        const blockedOnPrompt = await runtime.isTerminalBlockedOnInteractivePrompt(to)
        if (blockedOnPrompt) {
          throw new Error(
            `Cannot dispatch --inject to terminal ${to}: the agent is waiting on an interactive ` +
              'prompt (for example a directory-trust, permission, or upgrade prompt). Injecting now ' +
              'would answer that prompt instead of delivering the task. Answer it in the terminal, ' +
              'then dispatch again — or dispatch without --inject and send the prompt manually.'
          )
        }
      }

      const dispatchAuthority = runtime.getOrchestrationDispatchAuthority(to)
      const assigneePaneKey =
        dispatchAuthority?.paneKey ?? runtime.getTerminalPaneKey(to) ?? undefined
      const processIncarnation =
        dispatchAuthority?.paneKey && dispatchAuthority.processIncarnation
          ? dispatchAuthority.processIncarnation
          : undefined
      if (params.inject && (!assigneePaneKey || !processIncarnation)) {
        throw new OrchestrationError(
          'stable_pane_required',
          `Terminal ${to} has no stable pane/process incarnation for lifecycle authority.`
        )
      }

      revalidateLegacyCoordinator?.()
      const ctx = db.createDispatchContext(
        params.task,
        to,
        assigneePaneKey,
        dispatchAuthority?.launchTokenHash ?? undefined,
        processIncarnation
      )
      const dispatchCapability = params.inject
        ? db.mintDispatchCapability({
            dispatchId: ctx.id,
            paneKey: assigneePaneKey as string,
            processIncarnation: processIncarnation as string
          })
        : undefined

      // Why: built after ctx so dispatchId is the real ctx.id, letting heartbeats attribute liveness to a specific dispatch context, not just a task.
      const preamble = buildDispatchPreamble({
        taskId: task.id,
        dispatchId: ctx.id,
        taskSpec: task.spec,
        coordinatorHandle: params.from ?? 'coordinator',
        workerHandle: to,
        dispatchCapability,
        devMode: params.devMode,
        cliCommand: runtime.getTerminalOrchestrationCliCommand(to)
      })

      let injected = false
      if (params.inject) {
        // Why (ORCA-191): `tui-idle` is satisfied by stored idle/title state, a
        // known-ready preview, or foreground quiescence — for Codex all three
        // land ~1-4 s before the composer accepts input, so the preamble is
        // typed into a redraw and swallowed. Hold the write until the agent's
        // own marker says the composer mounted. This never refuses: a missing
        // marker is not evidence of unreadiness, so expiry proceeds and records
        // `proven`. It also only ever waits while a marker is pending — see
        // `AgentComposerReadinessTracker.wait`.
        const composerReady = await runtime.waitForAgentComposerReady(to)
        let pendingAcceptance: Promise<AgentTurnAcceptance>
        let submit: AgentPromptSubmitProbe | null
        try {
          const sent = await runtime.sendTerminalAgentPromptObservingTurn(to, preamble)
          pendingAcceptance = sent.turnAcceptance
          submit = sent.submit
          injected = true
        } catch (err) {
          db.failDispatch(ctx.id, err instanceof Error ? err.message : String(err))
          throw err
        }
        // Why (ORCA-191): only a capability-bearing injection that reached its
        // confirmation point is monitored — a tracking dispatch without --inject
        // never receives a preamble and must never be failed for its silence.
        db.armDispatchLifecycleDeadline(ctx.id)
        db.recordDispatchComposerReadiness(ctx.id, composerReady.proven)
        runtime.ensureOrchestrationDispatchDeadlineMonitor()
        // Why: not awaited. Turn acceptance never refuses, and its Enter retry
        // (ORCA-754) runs after the write, so holding the RPC open would only
        // add latency. It lands on the dispatch row, where `dispatch show`
        // reads it and the deadline's failure reason uses it.
        void recordTurnAcceptanceInBackground(db, ctx.id, pendingAcceptance, submit)
      }

      // Why: returnPreamble is opt-in because the preamble is several hundred bytes most callers don't need in the response.
      if (params.returnPreamble) {
        return { dispatch: ctx, injected, preamble }
      }
      return { dispatch: ctx, injected }
    }
  }),

  defineMethod({
    name: 'orchestration.dispatchShow',
    params: DispatchShowParams,
    handler: (params, { runtime }) => {
      const db = runtime.getOrchestrationDb()
      if (!params.task) {
        throw new Error('Missing --task')
      }
      const ctx = db.getDispatchContext(params.task)

      // Why: the preamble is derived from the current task spec, so it can be regenerated deterministically even after dispatch completes.
      if (params.preamble) {
        const task = db.getTask(params.task)
        if (!task) {
          throw new Error(`Task not found: ${params.task}`)
        }
        const workerHandle = ctx?.assignee_handle ?? 'worker'
        const preamble = buildDispatchPreamble({
          taskId: task.id,
          // Why: use the real ctx.id when present so the preview matches what was injected; placeholder when no dispatch has occurred yet.
          dispatchId: ctx?.id ?? 'ctx_preview',
          taskSpec: task.spec,
          coordinatorHandle: params.from ?? 'coordinator',
          workerHandle,
          devMode: params.devMode,
          ...(ctx ? { cliCommand: runtime.getTerminalOrchestrationCliCommand(workerHandle) } : {})
        })
        return { dispatch: ctx ?? null, preamble }
      }

      return { dispatch: ctx ?? null }
    }
  }),

  defineMethod({
    name: 'orchestration.ask',
    params: AskParams,
    handler: async (
      params,
      { runtime, signal, orchestrationCapability, recordMutationReceipt }
    ) => {
      // Why: group addresses have no unambiguous first-answer authority.
      if (params.to && isGroupAddress(params.to)) {
        throw new Error(
          'ask does not support group addresses; use send for non-blocking fan-out questions'
        )
      }

      const db = runtime.getOrchestrationDb()
      const sender = authenticateRemoteAwareSender(runtime, params, 'question')
      const from = sender.handle
      // Why: echoed on every return so a clamped caller reports the budget actually waited, not the one it asked for.
      const timeoutMs = clampOrchestrationAskTimeoutMs(params.timeoutMs)
      const paneKey = sender.paneKey ?? runtime.getTerminalPaneKey(from) ?? undefined
      const activeRemoteAttachment = paneKey
        ? db.findActiveRemoteAttachmentForPane(paneKey)
        : undefined
      // Why skip an explicit target: the federated path would refuse it after the reopen committed.
      const reopenedRemoteAttachment =
        activeRemoteAttachment ||
        !paneKey ||
        ((params.to || params.run) && !addressesRunHome(db, params)) ||
        db.getActiveDispatchForIdentity(from, paneKey)
          ? undefined
          : reopenSettledRemoteAttachmentForAsk(db, {
              paneKey,
              capability: orchestrationCapability,
              processIncarnation: runtime.getTerminalProcessIncarnation(from)
            })
      const remoteAttachment = activeRemoteAttachment ?? reopenedRemoteAttachment
      if (remoteAttachment) {
        rejectFederatedExplicitTarget(db, params)
        return askRemoteRunHome({
          params: { ...params, timeoutMs },
          runtime,
          signal,
          orchestrationCapability,
          recordMutationReceipt,
          from,
          paneKey: paneKey as string,
          dispatchId: remoteAttachment.dispatch_id,
          taskId: remoteAttachment.task_id,
          reopened: reopenedRemoteAttachment !== undefined
        })
      }
      let activeDispatch = db.getActiveDispatchForIdentity(from, paneKey)
      const reopenedDispatch = activeDispatch
        ? undefined
        : renewDispatchForMemberAsk(db, {
            handle: from,
            paneKey,
            capability: orchestrationCapability,
            processIncarnation: runtime.getTerminalProcessIncarnation(from) ?? undefined
          })
      activeDispatch ??= reopenedDispatch
      if (!activeDispatch) {
        throw new OrchestrationError(
          'dispatch_inactive',
          'ask requires an active supervised Dispatch.'
        )
      }
      // Why: the member must send worker_done again, so the CLI tells it its Dispatch reopened.
      const reopened = reopenedDispatch ? { reopenedDispatchId: reopenedDispatch.id } : {}
      if (activeDispatch.capability_hash) {
        const authority = db.verifyDispatchCapability({
          dispatchId: activeDispatch.id,
          capability: orchestrationCapability,
          paneKey,
          processIncarnation: runtime.getTerminalProcessIncarnation(from) ?? undefined
        })
        if (!authority.valid) {
          throw new OrchestrationError('dispatch_capability_invalid', authority.reason)
        }
      }
      const options =
        params.options
          ?.split(',')
          .map((s) => s.trim())
          .filter(Boolean) ?? []
      let question = params.resume ? db.getQuestion(params.resume) : undefined
      if (params.resume) {
        if (!question || question.dispatch_id !== activeDispatch.id) {
          throw new OrchestrationError(
            'question_not_found',
            `Question ${params.resume} does not belong to this active Dispatch.`
          )
        }
      } else {
        const run = db.getRun(activeDispatch.run_id)
        if (!run || run.legacy === 1) {
          throw new OrchestrationError(
            'run_not_found',
            `Run ${activeDispatch.run_id} was not found.`
          )
        }
        if (params.run && params.run !== run.id) {
          throw new OrchestrationError(
            'dispatch_run_mismatch',
            `Dispatch ${activeDispatch.id} belongs to Run ${run.id}, not ${params.run}.`
          )
        }
        if (params.to && params.to !== `run:${run.id}` && params.to !== run.coordinator_handle) {
          throw new OrchestrationError(
            'dispatch_run_mismatch',
            `ask from Dispatch ${activeDispatch.id} must target its owning Run ${run.id}.`
          )
        }
        const created = db.createQuestion({
          runId: run.id,
          dispatchId: activeDispatch.id,
          askerHandle: from,
          question: params.question as string,
          options
        })
        question = created.question
        runtime.notifyMessageArrived(`run:${run.id}`, created.message.type)
      }

      const questionId = question.message_id
      recordMutationReceipt?.({
        accepted: true,
        answer: null,
        messageId: questionId,
        threadId: questionId,
        timedOut: false,
        cancelled: false,
        connectionLost: false,
        timeoutMs,
        ...reopened
      })
      const deadline = Date.now() + timeoutMs
      const releaseBlockedAsk = holdBlockedAsk(runtime, { handle: from, paneKey, questionId })
      try {
        while (true) {
          const current = db.getQuestion(questionId)
          if (!current || current.status === 'closed') {
            throw new OrchestrationError(
              'dispatch_inactive',
              `Question ${questionId} closed because its Dispatch is inactive.`
            )
          }
          if (current.status === 'answered') {
            return {
              answer: current.answer_body,
              messageId: questionId,
              answerMessageId: current.answer_message_id,
              threadId: questionId,
              timedOut: false,
              cancelled: false,
              connectionLost: false,
              timeoutMs,
              ...reopened
            }
          }
          if (signal?.aborted) {
            return {
              answer: null,
              messageId: questionId,
              threadId: questionId,
              timedOut: false,
              cancelled: true,
              connectionLost: true,
              timeoutMs,
              ...reopened
            }
          }
          const remainingMs = deadline - Date.now()
          if (remainingMs <= 0) {
            return {
              answer: null,
              messageId: questionId,
              threadId: questionId,
              timedOut: true,
              cancelled: false,
              connectionLost: false,
              timeoutMs,
              ...reopened
            }
          }
          await runtime.waitForMessage(`dispatch:${activeDispatch.id}`, {
            timeoutMs: remainingMs,
            signal
          })
        }
      } finally {
        releaseBlockedAsk()
      }
    }
  }),

  ...ORCHESTRATION_GATE_METHODS,

  defineMethod({
    name: 'orchestration.reset',
    params: ResetParams,
    handler: (params, { runtime }) => {
      const db = runtime.getOrchestrationDb()
      if (params.all) {
        runtime.stopOrchestrationFederationRelay()
        db.resetAll()
        return { reset: 'all' }
      }
      if (params.tasks) {
        runtime.stopOrchestrationFederationRelay()
        db.resetTasks()
        return { reset: 'tasks' }
      }
      if (params.messages) {
        db.resetMessages()
        return { reset: 'messages' }
      }
      throw new Error('Invalid reset scope')
    }
  })
]

async function askRemoteRunHome(args: {
  params: z.infer<typeof AskParams>
  runtime: OrcaRuntimeService
  signal?: AbortSignal
  orchestrationCapability?: string
  recordMutationReceipt?: (receipt: unknown) => void
  from: string
  paneKey: string
  dispatchId: string
  taskId: string
  reopened: boolean
}): Promise<unknown> {
  const db = args.runtime.getOrchestrationDb()
  const timeoutMs = clampOrchestrationAskTimeoutMs(args.params.timeoutMs)
  const reopened = args.reopened ? { reopenedDispatchId: args.dispatchId } : {}
  const authority = {
    dispatchId: args.dispatchId,
    capability: args.orchestrationCapability,
    paneKey: args.paneKey,
    processIncarnation: args.runtime.getTerminalProcessIncarnation(args.from)
  }
  const refusal = db.verifyRemoteAttachmentAuthority(authority)
    ? null
    : standingRemoteMemberRefusal(
        db.diagnoseRemoteAttachmentAuthority(authority) ?? 'capability_mismatch',
        'question'
      )
  if (refusal) {
    throw refuseRemoteMemberMail(db, { dispatchId: args.dispatchId, type: 'question', refusal })
  }
  const options =
    args.params.options
      ?.split(',')
      .map((option) => option.trim())
      .filter(Boolean) ?? []
  let questionId = args.params.resume
  if (questionId) {
    const existing = db.getRemoteQuestion(questionId)
    if (!existing || existing.dispatch_id !== args.dispatchId) {
      throw new OrchestrationError(
        'question_not_found',
        `Question ${questionId} does not belong to this remote Dispatch.`
      )
    }
  } else {
    const relay = db.enqueueFederationRelay({
      dispatchId: args.dispatchId,
      direction: 'to_home',
      kind: 'question',
      payload: JSON.stringify({
        from: args.from,
        subject: 'Question',
        body: args.params.question as string,
        type: 'question',
        priority: 'normal',
        threadId: null,
        payload: JSON.stringify({
          taskId: args.taskId,
          dispatchId: args.dispatchId,
          question: args.params.question,
          options
        })
      }),
      remoteQuestion: true
    })
    questionId = relay.message_id
  }
  args.recordMutationReceipt?.({
    accepted: true,
    answer: null,
    messageId: questionId,
    threadId: questionId,
    timedOut: false,
    cancelled: false,
    connectionLost: false,
    timeoutMs,
    ...reopened
  })
  const deadline = Date.now() + timeoutMs
  const releaseBlockedAsk = holdBlockedAsk(args.runtime, {
    handle: args.from,
    paneKey: args.paneKey,
    questionId
  })
  try {
    while (true) {
      const question = db.getRemoteQuestion(questionId)
      if (!question || question.status === 'closed') {
        throw new OrchestrationError(
          'dispatch_inactive',
          `Question ${questionId} closed because its remote Dispatch is inactive.`
        )
      }
      if (question.status === 'answered') {
        return {
          answer: question.answer_body,
          messageId: questionId,
          answerMessageId: question.answer_message_id,
          threadId: questionId,
          timedOut: false,
          cancelled: false,
          connectionLost: false,
          timeoutMs,
          ...reopened
        }
      }
      if (args.signal?.aborted) {
        return {
          answer: null,
          messageId: questionId,
          threadId: questionId,
          timedOut: false,
          cancelled: true,
          connectionLost: true,
          timeoutMs,
          ...reopened
        }
      }
      const remainingMs = deadline - Date.now()
      if (remainingMs <= 0) {
        return {
          answer: null,
          messageId: questionId,
          threadId: questionId,
          timedOut: true,
          cancelled: false,
          connectionLost: false,
          timeoutMs,
          ...reopened
        }
      }
      await args.runtime.waitForMessage(`dispatch:${args.dispatchId}`, {
        timeoutMs: remainingMs,
        signal: args.signal
      })
    }
  } finally {
    releaseBlockedAsk()
  }
}
