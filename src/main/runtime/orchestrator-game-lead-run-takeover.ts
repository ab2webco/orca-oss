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
  if (!run) {
    return null
  }
  try {
    const bound = db.bindRun({
      runId: run.id,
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
  cancelWaiters(`run:${run.id}`)
  return run.id
}

/** On `--fresh`, the Run of the outgoing lead's pane moves to the caller's; `{ boundRun }` when it did. */
export function freshLeadRunOf(
  takeOverRun: GameLeadsDeps['takeOverRun'],
  outgoingPane: string | null,
  handle: string,
  paneKey: string | null
): { boundRun?: string } {
  if (!takeOverRun || !outgoingPane || !paneKey || outgoingPane === paneKey) {
    return {}
  }
  const boundRun = takeOverRun(outgoingPane, { handle, paneKey })
  return boundRun ? { boundRun } : {}
}
