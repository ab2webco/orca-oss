import React, { useCallback } from 'react'
import { useWorktreeAgentRows } from '@/components/sidebar/useWorktreeAgentRows'
import { CompactAgentRow } from '@/components/sidebar/worktree-card-compact-agent-row'
import { activateWorktreeAgentTab } from '@/components/sidebar/worktree-agent-row-actions'
import { hostPaneKeyOf } from '@/components/team-panel/team-panel-lead-read'
import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../../../../shared/execution-host'
import type { DashboardAgentRow } from '@/components/dashboard/useDashboardData'

export type TeamSidebarAgentTabsShow = 'live' | 'working'

const keeps = (row: DashboardAgentRow, show: TeamSidebarAgentTabsShow): boolean =>
  row.rowSource !== 'subagent' &&
  (show === 'working'
    ? row.state === 'working'
    : row.state === 'working' || row.state === 'blocked' || row.state === 'waiting')

/**
 * One workspace's agent tabs as the Workspaces view draws them (CompactAgentRow); a click opens the
 * tab on the workspace's own host (ORCA-1757).
 */
export function TeamSidebarAgentTabs({
  worktreeId,
  hostId,
  show,
  now,
  hide
}: {
  worktreeId: string
  hostId: string
  show: TeamSidebarAgentTabsShow
  now: number
  /** Pane keys (`hostPaneKeyOf`) not to draw, such as an offline host's lead's members. */
  hide?: ReadonlySet<string>
}): React.JSX.Element | null {
  const rows = useWorktreeAgentRows(worktreeId)
  const onActivate = useCallback(
    (tabId: string, paneKey: string) =>
      activateWorktreeAgentTab(
        worktreeId,
        tabId,
        paneKey,
        // Why only a remote host: this computer's worktrees activate as they always have.
        hostId === LOCAL_EXECUTION_HOST_ID ? undefined : (hostId as ExecutionHostId)
      ),
    [hostId, worktreeId]
  )
  const shown = rows.filter((row) => keeps(row, show) && !hide?.has(hostPaneKeyOf(row.paneKey)))
  if (shown.length === 0) {
    return null
  }
  return (
    <>
      {shown.map((row) => (
        <div key={row.paneKey} data-team-sidebar-agent-tab={row.paneKey}>
          <CompactAgentRow agent={row} now={now} onActivate={onActivate} />
        </div>
      ))}
    </>
  )
}
