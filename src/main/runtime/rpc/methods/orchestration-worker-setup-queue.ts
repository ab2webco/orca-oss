import type { OrcaRuntimeService } from '../../orca-runtime'
import type { OrchestrationDb } from '../../orchestration/db'
import { LOCAL_SETUP_HOST } from '../../orchestration/worker-setup-admission'
import type { WorkerEffect, WorkerSetupReceipt } from './orchestration-worker-topology'
import {
  postQueuedStartHostEvent,
  type QueuedStartHost
} from './orchestration-queued-start-host-event'

/** The host's one setup slot, held by a start whose new worktree runs setup (ORCA-746). */
export type WorkerSetupSlot = { release: () => void; watching: boolean }

export type WorkerSetupQueued = { position: number; waitingOn: string }

// Why a fixed line: the launch, the fleet and the lead's queued alert print it after "waiting on".
export const GAME_STOP_HOLD = "the project's STOP"

export const setupHolderLabelOf = (project: string, label: string): string =>
  `${project} · ${label}`

const slotOf = (release: () => void): WorkerSetupSlot => ({ release, watching: false })

export async function admitWorkerSetup(args: {
  runtime: OrcaRuntimeService
  repoSelector: string
  taskId: string
  label: string
  /** The launching lead's worktree, whose project's STOP holds this start (ORCA-1484). */
  leadWorktreeId: string
  /** Runs the start once the slot frees; it owns the slot from then on. */
  start: (slot: WorkerSetupSlot) => Promise<void>
}): Promise<{ slot: WorkerSetupSlot } | { queued: WorkerSetupQueued }> {
  const repo = await args.runtime.showRepo(args.repoSelector)
  // Why per connection: an SSH setup spends the remote host's memory, not this machine's.
  const host = repo.connectionId ? `ssh:${repo.connectionId}` : LOCAL_SETUP_HOST
  const admission = await args.runtime.getWorkerSetupAdmission().admit({
    host,
    taskId: args.taskId,
    // Why the project: the slot is shared by every project on the host (ORCA-1480).
    label: setupHolderLabelOf(repo.displayName, args.label),
    heldBy: gameStopHoldOf(args.runtime, args.leadWorktreeId),
    start: (release) => args.start(slotOf(release))
  })
  return admission.admitted
    ? { slot: slotOf(admission.release) }
    : { queued: { position: admission.position, waitingOn: admission.waitingOn } }
}

/** What holds a start while its lead's project is stopped (ORCA-1484). */
export function gameStopHoldOf(
  runtime: OrcaRuntimeService,
  leadWorktreeId: string
): () => Promise<string | null> {
  // Why by worktree, not the lead's pane: the start may wait past that pane's life.
  return async () => {
    const { stopped } = await runtime.getGameBoard().stopState({ worktreeId: leadWorktreeId })
    return stopped ? GAME_STOP_HOLD : null
  }
}

/** Holds the slot until the new worktree's setup command ends; frees it at once when none runs. */
export function holdSlotForSetup(
  runtime: OrcaRuntimeService,
  slot: WorkerSetupSlot,
  setup: WorkerSetupReceipt,
  effects: readonly WorkerEffect[]
): void {
  const terminal = effects.find((effect) => effect.kind === 'setup')?.terminalId
  if (setup.state !== 'running' || !terminal) {
    slot.release()
    return
  }
  slot.watching = true
  void runtime.waitForSetupTerminalCompletion(terminal).then(slot.release, slot.release)
}

/** A start that waited for the slot; nobody awaits it, so a failure is mailed to the lead. */
export async function runQueuedStart(args: {
  runtime: OrcaRuntimeService
  runId: string
  taskId: string
  label: string
  slot: WorkerSetupSlot
  start: () => Promise<unknown>
  /** A start on a paired host, whose outcome sets or clears that host's start block. */
  onHost?: QueuedStartHost
}): Promise<void> {
  const fail = async (reason: string): Promise<void> => {
    postQueuedStartFailure({ ...args, db: args.runtime.getOrchestrationDb(), reason })
    if (args.onHost) {
      await postQueuedStartHostEvent(args.runtime, args.onHost, args.label, { reason })
    }
  }
  try {
    const result = (await args.start()) as { state?: string; lastError?: string }
    if (result.state === 'failed' || result.state === 'outcome_unknown') {
      await fail(result.lastError ?? result.state)
    } else if (args.onHost) {
      await postQueuedStartHostEvent(args.runtime, args.onHost, args.label, result)
    }
  } catch (error) {
    if (!args.slot.watching) {
      args.slot.release()
    }
    await fail(error instanceof Error ? error.message : String(error))
  }
}

function postQueuedStartFailure(args: {
  runtime: OrcaRuntimeService
  db: OrchestrationDb
  runId: string
  taskId: string
  label: string
  reason: string
}): void {
  const message = args.db.insertMessage({
    runId: args.runId,
    from: `task:${args.taskId}`,
    to: `run:${args.runId}`,
    subject: `Queued start of ${args.label} failed: ${args.reason}`,
    type: 'status',
    priority: 'high',
    payload: JSON.stringify({ taskId: args.taskId, reason: args.reason })
  })
  args.runtime.notifyMessageArrived(message.to_handle, message.type)
}
