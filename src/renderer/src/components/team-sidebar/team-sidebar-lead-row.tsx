import React from 'react'
import { Crown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'
import { teamAgeLabel, teamAgeText } from '@/components/team-panel/team-card-text'
import { agentNoNewsSince } from '@/components/sidebar/sidebar-row-age'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'
import type { AgentStatusState } from '../../../../shared/agent-status-types'
import { teamSidebarLeadStatus, type TeamSidebarLeadRow } from './team-sidebar-leads'
import { teamsHomeTeamLine } from './teams-home-text'

/** A lead's pane state and, when it went quiet past the stale window, its last news; both null when this window does not see the pane. */
export function useLeadPaneNews(
  paneKey: string | null,
  now: number
): { state: AgentStatusState | null; noNewsSince: number | null } {
  // Why get(): the store's statuses are a map; an index read returned undefined for every lead.
  const state = useAppStore((s) =>
    paneKey ? (s.agentStatusByPaneKey.get(paneKey)?.state ?? null) : null
  )
  const noNewsSince = useAppStore((s) =>
    paneKey ? agentNoNewsSince(s.agentStatusByPaneKey.get(paneKey), now) : null
  )
  return { state, noNewsSince }
}

/** A lead row's mark: the team's status, or idle once its pane stopped sending news. */
export function leadRowStatus(
  row: TeamSidebarLeadRow,
  news: { state: AgentStatusState | null; noNewsSince: number | null },
  openTeamStatus: TeamStatus | null
): TeamStatus | null {
  return news.noNewsSince !== null && !row.unproven
    ? 'idle'
    : teamSidebarLeadStatus(row, news.state, openTeamStatus)
}

/** The two lines of a lead row: mark, crown, title, role and age, then its host and team. */
export function TeamSidebarLeadRowBody({
  row,
  status,
  title,
  role,
  noNewsSince,
  now
}: {
  row: TeamSidebarLeadRow
  status: TeamStatus | null
  title: string
  role: string | null
  noNewsSince: number | null
  now: number
}): React.JSX.Element {
  // Why the members: a lead row is its project's team, and its size says what it runs (ORCA-1783).
  const detail = [
    row.hostLabel,
    teamsHomeTeamLine(row),
    row.unproven ? translate('teamSidebar.leads.unproven', 'Not shown running') : null
  ].filter((part): part is string => part !== null)
  const ageAt = noNewsSince ?? row.since
  const ageText = ageAt !== null ? teamAgeText(ageAt, now) : null
  const ageLabel =
    noNewsSince !== null
      ? translate('sidebar.row.noNewsLabel', 'No news for {{age}}', { age: ageText ?? '' })
      : row.since !== null
        ? teamAgeLabel(row.since, now)
        : undefined
  return (
    <>
      <span className="flex h-6 w-full min-w-0 items-center gap-[7px] text-[12.5px]">
        <span className="grid w-3.5 shrink-0 place-items-center">
          {status ? <TeamStatusMark status={status} /> : null}
        </span>
        <Crown className="size-3 shrink-0 text-foreground" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 items-center truncate">
          <b className="truncate font-medium text-foreground">{title}</b>
          {role ? (
            // Why shrink-0: at 280 px the title gives way first; the label read as 'Lea…'.
            <span
              data-team-sidebar-lead-role=""
              className="ml-1.5 max-w-[45%] shrink-0 truncate text-[11.5px] text-muted-foreground"
            >
              {role}
            </span>
          ) : null}
        </span>
        <span
          data-team-sidebar-lead-age=""
          data-no-news={noNewsSince !== null ? '' : undefined}
          title={ageLabel}
          aria-label={ageLabel}
          className={cn(
            'shrink-0 text-[11px] tabular-nums',
            noNewsSince !== null ? 'text-status-warning' : 'text-muted-foreground'
          )}
        >
          {noNewsSince !== null
            ? translate('sidebar.row.noNews', 'No news · {{age}}', { age: ageText ?? '' })
            : ageText}
        </span>
      </span>
      {detail.length > 0 ? (
        // Why two lines: at 280 px one line cut the waiting count, the part that asks for the person.
        <span className="-mt-1 line-clamp-2 break-words pl-[42px] text-left text-[11.5px] leading-4 text-muted-foreground">
          {detail.join(', ')}
        </span>
      ) : null}
    </>
  )
}
