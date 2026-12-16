import type { OrchestrationDb } from './orchestration/db'
import {
  sqliteOf,
  type EarlierLeadRunLead,
  type EarlierLeadRunPanes
} from './orchestrator-game-remote-members'

type OrphanRow = EarlierLeadRunPanes & { runId: string }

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
          AND d.status IN ('pending', 'dispatched')
          AND COALESCE(w.state, '') NOT IN ('stopped', 'abandoned', 'failed')
          AND COALESCE(w.stage, '') <> 'released'
        ORDER BY d.created_at DESC, d.rowid DESC`
    )
    .all() as OrphanRow[]
  const orphan = rows.find((row) => {
    const lead = leadOf(row)
    return lead.projectKey === projectKey && !lead.live
  })
  return orphan?.runId ?? null
}
