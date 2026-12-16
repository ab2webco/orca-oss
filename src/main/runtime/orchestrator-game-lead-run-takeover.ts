import type { OrchestrationDb } from './orchestration/db'
import type { GameLeadsDeps } from './orchestrator-game-lead-types'

type TakeoverDb = Pick<OrchestrationDb, 'getCurrentRunForPane' | 'bindRun'>

/**
 * Binds the outgoing lead's Run to a fresh lead's pane, so its members' reports ("Run home") reach
 * the new lead instead of a closed pane (ORCA-1338). The Run's id, or null when there was none to take.
 */
export function takeOverGameLeadRun(
  db: TakeoverDb,
  cancelWaiters: (key: string) => void,
  fromPaneKey: string,
  to: { handle: string; paneKey: string }
): string | null {
  const run = db.getCurrentRunForPane(fromPaneKey)
  return run ? bindGameLeadRun(db, cancelWaiters, run.id, to) : null
}

/** Binds a Run to the lead's pane; the Run's id, or null when the Run refused the new coordinator. */
export function bindGameLeadRun(
  db: Pick<OrchestrationDb, 'bindRun'>,
  cancelWaiters: (key: string) => void,
  runId: string,
  to: { handle: string; paneKey: string }
): string | null {
  try {
    const bound = db.bindRun({
      runId,
      coordinatorHandle: to.handle,
      coordinatorPaneKey: to.paneKey
    })
    if (!bound) {
      return null
    }
  } catch {
    // Why quiet: a Run with live legacy work refuses a new coordinator; the fresh lead still leads.
    return null
  }
  // Why: a wait the outgoing lead left on the Run would keep taking its members' mail.
  cancelWaiters(`run:${runId}`)
  return runId
}

/**
 * On `--fresh` (`outgoingPane` a pane key or null), the Run of the outgoing lead's pane moves to the caller's; `{ boundRun }` when it did.
 * When the pane holds no Run with unfinished work, the project's Run whose lead no longer runs and whose
 * members still work moves instead, or their reports keep going to a dead pane (ORCA-1766).
 */
export async function freshLeadRunOf(
  deps: Pick<GameLeadsDeps, 'takeOverRun' | 'takeOverOrphanRun'>,
  outgoingPane: string | null | false | undefined,
  projectKey: string,
  handle: string,
  paneKey: string | null
): Promise<{ boundRun?: string }> {
  // Why false or undefined: the caller is no fresh lead, so it takes no Run over.
  if (!paneKey || outgoingPane === false || outgoingPane === undefined) {
    return {}
  }
  const fromOutgoing =
    outgoingPane && outgoingPane !== paneKey && deps.takeOverRun
      ? deps.takeOverRun(outgoingPane, { handle, paneKey })
      : null
  // Why also after fromOutgoing: that Run may be empty while the project's members sit on another.
  const orphan = await deps.takeOverOrphanRun?.(projectKey, { handle, paneKey }).catch(() => null)
  const boundRun = orphan ?? fromOutgoing
  return boundRun ? { boundRun } : {}
}
