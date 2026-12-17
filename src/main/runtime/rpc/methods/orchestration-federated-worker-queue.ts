import { randomUUID } from 'node:crypto'
import type { OrchestrationDb } from '../../orchestration/db'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import type { SetupAdmissionRequest } from '../../orchestration/worker-setup-admission'
import { startFederatedWorker } from './orchestration-federated-worker-start'
import {
  gameStopHoldOf,
  runQueuedStart,
  setupHolderLabelOf,
  type WorkerSetupQueued
} from './orchestration-worker-setup-queue'

type FederatedStartArgs = Parameters<typeof startFederatedWorker>[0]
type Mutation = NonNullable<FederatedStartArgs['orchestrationMutation']>
type StartRefusal = {
  dispatchId?: unknown
  refusal?: { code?: unknown; data?: { waitingOn?: unknown } }
}

/**
 * Starts a member on a paired host behind this home's other starts there, and puts it back in
 * line when the host refuses as busy, the way a local start waits for its setup (ORCA-1536).
 */
export async function startQueuedFederatedWorker(args: FederatedStartArgs): Promise<unknown> {
  const { params, runtime, db, runId, task, orchestrationMutation } = args
  if (
    params.setupAdmission !== 'queue' ||
    params.worktree !== 'new-top-level' ||
    !orchestrationMutation
  ) {
    return startFederatedWorker(args)
  }
  const server = runtime.resolveOrchestrationWorkerServer(params.on as string)
  const leadWorktreeId = await runtime
    .showTerminal(params.from)
    .then((terminal) => terminal.worktreeId || null)
    .catch(() => null)
  const admission = runtime.getWorkerSetupAdmission()
  const label = setupHolderLabelOf(server.name, params.displayName ?? params.name ?? task.id)
  const queuedReceipt = (queued: WorkerSetupQueued): unknown => ({
    runId,
    taskId: task.id,
    state: 'queued',
    server: { environmentId: server.environmentId, name: server.name },
    setupQueue: queued
  })

  const attempt = async (release: () => void, mutation: Mutation): Promise<unknown> => {
    try {
      const started = await startFederatedWorker({ ...args, orchestrationMutation: mutation })
      const busy = busyRefusalOf(started)
      if (!busy) {
        return started
      }
      db.forgetRefusedRemoteStart(busy.dispatchId)
      // Why the home's name: the host's own text says `local`, its name for itself.
      const place = admission.deferBusy(request, `${server.name}, busy with ${busy.waitingOn}`)
      return queuedReceipt({ position: place.position, waitingOn: place.waitingOn })
    } finally {
      release()
    }
  }
  const request: SetupAdmissionRequest = {
    // Why per peer: one host's busy setup must not hold a start bound for another.
    host: `peer:${server.environmentId}`,
    taskId: task.id,
    label,
    ...(leadWorktreeId ? { heldBy: gameStopHoldOf(runtime, leadWorktreeId) } : {}),
    start: (release) =>
      runQueuedStart({
        runtime,
        runId,
        taskId: task.id,
        label,
        slot: { release, watching: false },
        onHost: { host: server.name, caller: { terminalHandle: params.from } },
        start: () => attemptWithOwnReceipt(db, orchestrationMutation, (m) => attempt(release, m))
      })
  }
  const admitted = await admission.admit(request)
  if (!admitted.admitted) {
    // Why: the mutation executor completes this request's receipt, which a Dispatch would open.
    db.beginMutationReceipt(orchestrationMutation)
    return queuedReceipt({ position: admitted.position, waitingOn: admitted.waitingOn })
  }
  return attempt(admitted.release, orchestrationMutation)
}

function busyRefusalOf(started: unknown): { dispatchId: string; waitingOn: string } | null {
  const result = started as StartRefusal
  if (result.refusal?.code !== 'setup_slot_busy' || typeof result.dispatchId !== 'string') {
    return null
  }
  const waitingOn = result.refusal.data?.waitingOn
  return {
    dispatchId: result.dispatchId,
    waitingOn: typeof waitingOn === 'string' ? waitingOn : 'another setup'
  }
}

/** A queued retry has no caller request, so it opens and settles a receipt of its own. */
async function attemptWithOwnReceipt(
  db: OrchestrationDb,
  first: Mutation,
  run: (mutation: Mutation) => Promise<unknown>
): Promise<unknown> {
  const mutation = { ...first, requestId: `${first.requestId}:queued:${randomUUID()}` }
  try {
    const result = await run(mutation)
    if (db.getMutationReceipt(mutation.callerFingerprint, mutation.requestId)) {
      db.completeMutationReceipt({ ...mutation, receipt: JSON.stringify(result) })
    }
    return result
  } catch (error) {
    if (!(error instanceof OrchestrationError && error.code === 'operation_unknown')) {
      db.discardPendingMutationReceipt(mutation.callerFingerprint, mutation.requestId)
    }
    throw error
  }
}
