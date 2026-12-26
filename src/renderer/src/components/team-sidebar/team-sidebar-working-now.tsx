import React, { useState } from 'react'
import { ChevronRight, Crown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { StatusDot } from '@/components/StatusDot'
import { hostPaneKeyOf } from '@/components/team-panel/team-panel-lead-read'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import type { TeamSidebarLive } from './team-sidebar-live'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'
import { TeamSidebarAgentTabs } from './team-sidebar-agent-tabs'
import { LINK } from './team-sidebar-home-links'

/** `koombea-ci · tambora-web · orca-oss 4`: each busy project, with its count past one. */
export function teamSidebarWorkingSummary(
  rows: readonly Pick<TeamSidebarProjectRow, 'name' | 'working'>[]
): string {
  return rows
    .filter((row) => row.working > 0)
    .map((row) => (row.working > 1 ? `${row.name} ${row.working}` : row.name))
    .join(' · ')
}

/** Members a lead's host counts working that no row here shows; the lead's team holds them. */
export function unseenWorkingOf(lead: TeamSidebarLeadRow, live: TeamSidebarLive): number {
  if (!lead.team || !lead.paneKey) {
    return 0
  }
  const seen = live.membersByLeadPane.get(hostPaneKeyOf(lead.paneKey))?.working ?? 0
  return Math.max(0, lead.team.working - seen)
}

/**
 * Every busy agent across projects, lead or not, as one line that opens to their tabs, so nothing
 * works unseen (ORCA-1757; the owner chose one collapsed line).
 */
export function TeamSidebarWorkingNow({
  rows,
  shownBelow,
  live,
  now,
  onSelectLead
}: {
  rows: readonly TeamSidebarProjectRow[]
  /** Keys of the projects the Projects list below shows; the line does not name them again. */
  shownBelow: ReadonlySet<string>
  live: TeamSidebarLive
  now: number
  onSelectLead: (lead: TeamSidebarLeadRow) => void
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false)
  const busy = rows.filter((row) => row.working > 0)
  const total = busy.reduce((sum, row) => sum + row.working, 0)
  if (total === 0) {
    return null
  }
  const summary = teamSidebarWorkingSummary(busy)
  // Why: a busy project listed under Active now read twice, once here and once there (ORCA-1783).
  const unseen = teamSidebarWorkingSummary(busy.filter((row) => !shownBelow.has(row.key)))
  // Why: with one host across the projects its name would repeat under each one (ORCA-1783).
  const manyHosts = new Set(rows.flatMap((row) => row.hosts.map((host) => host.hostId))).size > 1
  const count = translate('teamSidebar.projects.working', '{{count}} working', { count: total })
  return (
    <div className="px-2 pt-2" data-team-sidebar-working-now={total}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((before) => !before)}
        title={`${count}: ${summary}`}
        className={cn(LINK, 'mx-0 w-full')}
      >
        <StatusDot tone="info" glyph="spinner" />
        <span className="shrink-0 font-medium text-foreground">{count}</span>
        {unseen ? <span className="min-w-0 truncate text-muted-foreground">· {unseen}</span> : null}
        <ChevronRight
          className={cn(
            'ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform duration-150',
            open && 'rotate-90'
          )}
        />
      </button>
      {open ? (
        <div data-team-sidebar-working-now-list="" className="flex flex-col pb-1 pl-3 pr-1">
          {busy.map((row) => (
            <div
              key={row.key}
              data-team-sidebar-working-project={row.key}
              className="flex flex-col"
            >
              <span className="truncate px-1 pb-0.5 pt-1.5 text-[11px] text-muted-foreground">
                {[row.name, ...(manyHosts ? row.hosts.map((host) => host.label) : [])].join(' · ')}
              </span>
              {row.worktrees
                .filter((one) => (live.byWorktree.get(one.id)?.working ?? 0) > 0)
                .map((one) => (
                  <TeamSidebarAgentTabs
                    key={one.id}
                    worktreeId={one.id}
                    hostId={one.hostId}
                    show="working"
                    now={now}
                  />
                ))}
              {row.leads.map((lead) => {
                const unseen = unseenWorkingOf(lead, live)
                return unseen > 0 ? (
                  <button
                    key={lead.key}
                    type="button"
                    data-team-sidebar-working-team={lead.key}
                    onClick={() => onSelectLead(lead)}
                    className="flex h-6 min-w-0 items-center gap-1 rounded-sm px-1 text-left text-[11px] text-muted-foreground worktree-agent-row-hover"
                  >
                    <StatusDot tone="info" glyph="spinner" />
                    <Crown className="size-3 shrink-0 text-foreground" aria-hidden />
                    <span className="min-w-0 flex-1 truncate">
                      {translate('teamSidebar.workingNow.team', "{{count}} in {{lead}}'s team", {
                        count: unseen,
                        lead: lead.label ?? translate('teamSidebar.noLead.unnamed', 'The lead')
                      })}
                    </span>
                  </button>
                ) : null
              })}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  )
}
