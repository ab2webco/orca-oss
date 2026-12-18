import React from 'react'
import { translate } from '@/i18n/i18n'
import { useNow } from '@/components/dashboard/useNow'
import { useTeamSidebarLeadRowsStore } from '@/components/team-sidebar/use-team-sidebar-leads'
import {
  leadRowStatus,
  TeamSidebarLeadRowBody,
  useLeadPaneNews
} from '@/components/team-sidebar/team-sidebar-lead-row'
import { openTeamSidebarHome } from '@/components/team-sidebar/team-sidebar-follow'
import type { TeamSidebarLeadRow } from '@/components/team-sidebar/team-sidebar-leads'
import type { ExecutionHostId } from '../../../../shared/execution-host'
import { leadSourceOfHost } from './sidebar-listed-worktrees'

/** The lead registered in this workspace, matched by host and workspace; null when none runs here. */
export function useWorkspaceLead(
  worktreeId: string,
  hostId: ExecutionHostId
): TeamSidebarLeadRow | null {
  const source = leadSourceOfHost(hostId)
  return useTeamSidebarLeadRowsStore(
    (s) => s.rows.find((row) => row.worktreeId === worktreeId && row.hostId === source) ?? null
  )
}

/** Another project's lead reads as its workspace's row, under its own project (ORCA-1783, fase 6 §5 rule 3). */
export function WorktreeCardLeadContent({ row }: { row: TeamSidebarLeadRow }): React.JSX.Element {
  const now = useNow(30_000)
  const news = useLeadPaneNews(row.paneKey, now)
  const badge = translate('teamPanel.lead.badge', 'Lead')
  // Why only a plain click: Cmd, Ctrl and Shift keep selecting cards, as on any other card.
  const openHome = (event: React.MouseEvent): void => {
    if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
      openTeamSidebarHome({ kind: 'lead', paneKey: row.paneKey ?? '', worktreeId: row.worktreeId })
    }
  }
  return (
    <div
      className="flex w-full min-w-0 flex-col py-0.5"
      data-worktree-card-lead={row.key}
      onClick={openHome}
    >
      <TeamSidebarLeadRowBody
        row={row}
        status={leadRowStatus(row, news, null)}
        title={row.label ?? badge}
        role={row.label ? badge : null}
        noNewsSince={news.noNewsSince}
        now={now}
      />
    </div>
  )
}
