import type { SleepingAgentSessionRecord } from '../../shared/agent-session-resume'
import { parsePaneKey } from '../../shared/stable-pane-id'
import type { WorkspaceSessionState } from '../../shared/workspace-session-state-types'

function isWorkspaceSleepRecord(record: SleepingAgentSessionRecord): boolean {
  return (
    record.origin === 'worktree-sleep' &&
    (record.state !== 'done' || record.restoreOnTabOpenOnly === true)
  )
}

/**
 * Upstream's rule for a slept agent the window reopened in a fresh tab because its own tab was
 * gone: that sleep record is spent. Only a workspace-sleep record of this worktree whose tab is no
 * longer listed goes; null leaves the session as it was.
 */
export function dropStrandedSleepRecord(
  session: WorkspaceSessionState,
  worktreeId: string,
  paneKey: string
): WorkspaceSessionState | null {
  const record = session.sleepingAgentSessionsByPaneKey?.[paneKey]
  const tabId = record?.tabId ?? parsePaneKey(paneKey)?.tabId
  const tabListed = Object.values(session.tabsByWorktree).some((tabs) =>
    tabs.some((tab) => tab.id === tabId)
  )
  if (!record || record.worktreeId !== worktreeId || !isWorkspaceSleepRecord(record) || tabListed) {
    return null
  }
  const { [paneKey]: _dropped, ...rest } = session.sleepingAgentSessionsByPaneKey ?? {}
  return { ...session, sleepingAgentSessionsByPaneKey: rest }
}
