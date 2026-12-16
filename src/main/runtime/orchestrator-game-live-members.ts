import type { OrchestrationDb } from './orchestration/db'
import { sqliteOf } from './orchestrator-game-remote-members'

export type LiveMemberTerminal = { terminalHandle: string; name: string }

/**
 * The terminals of members a lead launched that still work, by the handle their dispatch or their
 * terminal resource names, so a daemon restart can say whose terminal it closes (ORCA-1766).
 */
export function liveMemberTerminalsOf(db: OrchestrationDb): LiveMemberTerminal[] {
  const rows = sqliteOf(db)
    .prepare(
      `SELECT COALESCE(r.terminal_handle, d.assignee_handle) AS terminalHandle,
              COALESCE(NULLIF(t.display_name, ''), NULLIF(t.task_title, ''), t.id) AS name
         FROM dispatch_contexts d
         JOIN runs run ON run.id = d.run_id
         LEFT JOIN tasks t ON t.id = d.task_id
         LEFT JOIN worker_dispatches w ON w.dispatch_id = d.id
         LEFT JOIN worker_terminal_resources r
           ON r.owner_dispatch_id = d.id AND r.ownership_state = 'owned'
        WHERE run.legacy = 0
          AND d.status IN ('pending', 'dispatched')
          AND COALESCE(w.state, '') NOT IN ('stopped', 'abandoned', 'failed')
          AND COALESCE(w.stage, '') <> 'released'
          AND COALESCE(r.terminal_handle, d.assignee_handle) IS NOT NULL
        ORDER BY d.created_at, d.rowid`
    )
    .all() as LiveMemberTerminal[]
  const seen = new Set<string>()
  return rows.filter((row) => !seen.has(row.terminalHandle) && seen.add(row.terminalHandle))
}
