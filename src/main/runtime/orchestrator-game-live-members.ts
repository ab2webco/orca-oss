import type { OrchestrationDb } from './orchestration/db'
import { sqliteOf } from './orchestrator-game-remote-members'

export type LiveMemberTerminal = {
  terminalHandle: string
  name: string
  worktreeId?: string | null
}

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
  // Why: a member a lead on another machine launched exists on this host only as an attachment.
  const attached = sqliteOf(db)
    .prepare(
      `SELECT a.terminal_handle AS terminalHandle, a.worktree_id AS worktreeId,
              COALESCE(NULLIF(t.display_name, ''), NULLIF(t.task_title, ''), a.task_id) AS name
         FROM remote_dispatch_attachments a
         LEFT JOIN tasks t ON t.id = a.task_id
        WHERE a.state IN ('starting', 'ready', 'start_unknown', 'stopping', 'stop_unknown')
          AND a.stage <> 'released'
          AND a.terminal_handle IS NOT NULL
        ORDER BY a.created_at, a.rowid`
    )
    .all() as LiveMemberTerminal[]
  const seen = new Set<string>()
  return [...rows, ...attached].filter(
    (row) => !seen.has(row.terminalHandle) && seen.add(row.terminalHandle)
  )
}

/**
 * A host-side attachment stores no title, so its member is named by its worktree's display name when
 * the host knows one, else by the task id it has.
 */
export function namedByWorktree(
  members: readonly LiveMemberTerminal[],
  displayNameOf: (worktreeId: string) => string | undefined
): LiveMemberTerminal[] {
  return members.map((member) => ({
    ...member,
    name: (member.worktreeId && displayNameOf(member.worktreeId)) || member.name
  }))
}

/** The daemon session of each member terminal this runtime holds (a ptyId is the daemon sessionId). */
export function memberSessionsOf(
  members: readonly LiveMemberTerminal[],
  handleByPtyId: ReadonlyMap<string, string>
): { sessionId: string; name: string }[] {
  const ptyIdByHandle = new Map([...handleByPtyId].map(([ptyId, handle]) => [handle, ptyId]))
  return members.flatMap(({ terminalHandle, name }) => {
    const sessionId = ptyIdByHandle.get(terminalHandle)
    return sessionId ? [{ sessionId, name }] : []
  })
}

/** Only the members whose session the daemon still runs. */
export function onlyLiveSessions<T extends { sessionId: string }>(
  members: readonly T[],
  liveSessionIds: ReadonlySet<string>
): T[] {
  return members.filter((member) => liveSessionIds.has(member.sessionId))
}
