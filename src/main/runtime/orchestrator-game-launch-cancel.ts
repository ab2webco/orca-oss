import type { GameMemberSession } from '../../shared/orchestrator-game-member-sessions'
import type { WorkerSetupAdmission } from './orchestration/worker-setup-admission'
import type { GameMemberSessionStore } from './orchestrator-game-member-session-store'

/** What `orca game cancel-launch` took out of the setup queue. */
export type GameLaunchCancel = { ticket: string; taskId: string; waitedOn: string }

export const QUEUED_LAUNCH_CANCELLED = 'Launch cancelled while queued for a setup slot'

type Deps = {
  store: Pick<GameMemberSessionStore, 'read' | 'remove'>
  admission: Pick<WorkerSetupAdmission, 'withdraw' | 'startingTaskIds'>
  /** Ends the task, so neither a freed slot nor resume-members runs it; a queued launch has no Dispatch yet. */
  settleTask: (taskId: string, reason: string) => void
}

/** Withdraws each member's queued start and settles its task; returns the tickets withdrawn (ORCA-1079). */
export function withdrawQueuedGameStarts(
  deps: Omit<Deps, 'store'>,
  members: readonly Pick<GameMemberSession, 'ticket' | 'taskId'>[]
): string[] {
  return members.flatMap((member) => {
    const place = deps.admission.withdraw(member.taskId)
    if (!place) {
      return []
    }
    deps.settleTask(member.taskId, QUEUED_LAUNCH_CANCELLED)
    return [member.ticket]
  })
}

/** Takes one queued launch, named by ticket, task id or dispatch id, out of the queue and forgets it (ORCA-1480). */
export async function cancelQueuedGameLaunch(
  deps: Deps,
  projectKey: string,
  key: string
): Promise<GameLaunchCancel> {
  const read = await deps.store.read(projectKey)
  if (!read.ok) {
    throw new Error(read.reason)
  }
  const wanted = key.trim()
  const member = read.members.find(
    (one) =>
      one.ticket === wanted.toUpperCase() || one.taskId === wanted || one.dispatchId === wanted
  )
  if (!member) {
    throw new Error(`No launch of ${wanted} is saved in this project.`)
  }
  const place = deps.admission.withdraw(member.taskId)
  if (!place) {
    // Why refuse: a start past the queue has a session or a setup running, which only a stop ends.
    const started =
      member.dispatchId !== null || deps.admission.startingTaskIds().includes(member.taskId)
    throw new Error(
      started
        ? `${member.ticket} is not queued: its launch already started. Stop it with \`orca game remove\`.`
        : `${member.ticket} is not queued for a setup slot.`
    )
  }
  deps.settleTask(member.taskId, QUEUED_LAUNCH_CANCELLED)
  await deps.store.remove(projectKey, [member.ticket])
  return { ticket: member.ticket, taskId: member.taskId, waitedOn: place.waitingOn }
}
