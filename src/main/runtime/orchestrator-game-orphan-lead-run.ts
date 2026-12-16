import type { OrchestrationDb } from './orchestration/db'
import {
  sqliteOf,
  type EarlierLeadRunLead,
  type EarlierLeadRunPanes
} from './orchestrator-game-remote-members'

type OrphanRow = EarlierLeadRunPanes & { runId: string }

// Why shared: "has a member at work" must mean the same when picking an orphan and when sparing a held Run.
const MEMBER_AT_WORK = `d.status IN ('pending', 'dispatched')
          AND COALESCE(w.state, '') NOT IN ('stopped', 'abandoned', 'failed')
          AND COALESCE(w.stage, '') <> 'released'`

/** Whether a Run still has a member at work, so binding another Run to its pane would strand them. */
export function runHasMemberAtWork(db: OrchestrationDb, runId: string): boolean {
  return Boolean(
    sqliteOf(db)
      .prepare(
        `SELECT 1 FROM dispatch_contexts d
         LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
        WHERE d.run_id = ? AND ${MEMBER_AT_WORK} LIMIT 1`
      )
      .get(runId)
  )
}

/**
 * The newest Run of the project whose lead no longer runs here and that still has a member at work,
 * for a fresh lead whose roster record names no Run to take over (ORCA-1766). Null when there is none.
 */
export function orphanedLeadRunOf(
  db: OrchestrationDb,
  projectKey: string,
  leadOf: (run: EarlierLeadRunPanes) => EarlierLeadRunLead
): string | null {
  const rows = sqliteOf(db)
    .prepare(
      `SELECT d.run_id AS runId, r.coordinator_handle AS coordinatorHandle,
              r.coordinator_pane_key AS coordinatorPaneKey, t.created_by_pane_key AS creatorPaneKey,
              CASE WHEN json_valid(w.start_options)
                THEN json_extract(w.start_options, '$.leadWorktreeId') END AS leadWorktreeId
         FROM dispatch_contexts d
         JOIN runs r ON r.id = d.run_id
         LEFT JOIN tasks t ON t.id = d.task_id
         LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
        WHERE r.legacy = 0
          AND ${MEMBER_AT_WORK}
        ORDER BY d.created_at DESC, d.rowid DESC`
    )
    .all() as OrphanRow[]
  const orphan = rows.find((row) => {
    const lead = leadOf(row)
    return lead.projectKey === projectKey && !lead.live
  })
  return orphan?.runId ?? null
}
