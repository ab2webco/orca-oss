import React, { useMemo, useState } from 'react'
import { Check, ChevronDown, ChevronRight, Server } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import { TeamSidebarSectionLabel } from './team-sidebar-sections'
import { teamSidebarProjectList } from './team-sidebar-project-list'
import {
  updateTeamSidebarProjectPrefs,
  useTeamSidebarProjectPrefs
} from './team-sidebar-project-prefs-store'
import { TeamSidebarProjectRowView } from './team-sidebar-project-row'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'
import type { TeamSidebarLive } from './team-sidebar-live'

type HostOption = { hostId: string; label: string }

function hostOptionsOf(rows: readonly TeamSidebarProjectRow[]): HostOption[] {
  const byId = new Map<string, HostOption>()
  for (const row of rows) {
    for (const host of row.hosts) {
      byId.set(host.hostId, byId.get(host.hostId) ?? { hostId: host.hostId, label: host.label })
    }
  }
  return [...byId.values()].sort(
    (a, b) =>
      Number(b.hostId === LOCAL_EXECUTION_HOST_ID) - Number(a.hostId === LOCAL_EXECUTION_HOST_ID) ||
      a.label.localeCompare(b.label)
  )
}

function HostFilter({
  hostId,
  options,
  onChange
}: {
  hostId: string | null
  options: readonly HostOption[]
  onChange: (hostId: string | null) => void
}): React.JSX.Element {
  const allHosts = translate('teamSidebar.projects.host.all', 'All hosts')
  const chosen = options.find((one) => one.hostId === hostId)
  const label = chosen?.label ?? allHosts
  const items: (HostOption | null)[] = [null, ...options]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          data-team-sidebar-host-filter={hostId ?? 'all'}
          aria-label={translate('teamSidebar.projects.host.label', 'Host: {{host}}', {
            host: label
          })}
          className={cn(
            'h-7 shrink-0 gap-1 px-1.5 text-xs',
            chosen ? 'text-foreground' : 'text-muted-foreground'
          )}
        >
          <Server className="size-3.5" />
          {chosen ? <span className="max-w-16 truncate">{label}</span> : null}
          <ChevronDown className="size-3" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {items.map((item, index) => (
          <React.Fragment key={item?.hostId ?? 'all'}>
            {index === 1 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem
              data-team-sidebar-host-option={item?.hostId ?? 'all'}
              onSelect={() => onChange(item?.hostId ?? null)}
            >
              <span className="flex-1 truncate">{item?.label ?? allHosts}</span>
              {(item?.hostId ?? null) === (chosen?.hostId ?? null) ? (
                <Check className="size-3.5" />
              ) : null}
            </DropdownMenuItem>
          </React.Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A group heading inside Projects: the host header's type, with a disclosure for Others. */
function GroupHeader({
  group,
  title,
  count,
  open,
  onToggle
}: {
  group: string
  title: string
  count: number
  open: boolean
  onToggle: (() => void) | null
}): React.JSX.Element {
  const body = (
    <>
      <span className="truncate">{title}</span>
      <span className="tabular-nums">{count}</span>
      {onToggle ? (
        <ChevronRight
          className={cn(
            'ml-auto size-3 shrink-0 transition-transform duration-150',
            open && 'rotate-90'
          )}
          aria-hidden
        />
      ) : null}
    </>
  )
  const className =
    'flex w-full min-w-0 items-center gap-1.5 px-2 pb-0.5 pt-2 text-[11px] text-muted-foreground'
  return onToggle ? (
    <button
      type="button"
      aria-expanded={open}
      data-team-sidebar-project-group={group}
      onClick={onToggle}
      className={cn(
        className,
        'rounded-sm text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
      )}
    >
      {body}
    </button>
  ) : (
    <div data-team-sidebar-project-group={group} className={className}>
      {body}
    </div>
  )
}

/**
 * The other projects by what happens in them: Pinned, Active now, Recent and Others, those that need
 * the person first. A host menu only when they span two hosts, group headings only when there are two
 * groups; the rail's Search finds one by name (ORCA-1757, ORCA-1783).
 */
export function TeamSidebarProjectsSection({
  rows,
  live,
  now,
  onSelect
}: {
  /** The projects to list: the open one and those a lead row opens are already left out. */
  rows: readonly TeamSidebarProjectRow[]
  live: TeamSidebarLive
  now: number
  onSelect: (row: TeamSidebarProjectRow) => void
}): React.JSX.Element | null {
  const prefs = useTeamSidebarProjectPrefs()
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const hostOptions = useMemo(() => hostOptionsOf(rows), [rows])
  const manyHosts = hostOptions.length > 1
  // Why: a saved host that holds no project now, or the only one, reads as All hosts, never as a filter.
  const hostId =
    manyHosts && hostOptions.some((one) => one.hostId === prefs.hostId) ? prefs.hostId : null
  const list = useMemo(
    () => teamSidebarProjectList(rows, { hostId, pinned: prefs.pinned }, now),
    [hostId, now, prefs.pinned, rows]
  )
  // Why: with no other project there is nothing to list; the header already names the open one.
  if (rows.length === 0) {
    return null
  }
  const pinned = new Set(prefs.pinned)
  const rowView = (row: TeamSidebarProjectRow): React.JSX.Element => (
    <TeamSidebarProjectRowView
      key={row.key}
      row={row}
      live={live}
      current={false}
      expanded={expanded.has(row.key)}
      pinned={pinned.has(row.key)}
      showHosts={manyHosts}
      now={now}
      onSelect={() => onSelect(row)}
      onToggle={() =>
        setExpanded((before) => {
          const next = new Set(before)
          if (!next.delete(row.key)) {
            next.add(row.key)
          }
          return next
        })
      }
      onPin={() =>
        updateTeamSidebarProjectPrefs((before) => ({
          ...before,
          pinned: before.pinned.includes(row.key)
            ? before.pinned.filter((one) => one !== row.key)
            : [...before.pinned, row.key]
        }))
      }
    />
  )
  const groups: [string, string, string, TeamSidebarProjectRow[]][] = [
    ['pinned', 'teamSidebar.projects.group.pinned', 'Pinned', list.body.pinned],
    ['active', 'teamSidebar.projects.group.active', 'Active now', list.body.active],
    ['recent', 'teamSidebar.projects.group.recent', 'Recent', list.body.recent]
  ]
  const others = list.body.others
  const groupCount =
    groups.filter(([, , , members]) => members.length > 0).length + (others.length > 0 ? 1 : 0)
  // Why: one group under the Projects heading only says the heading twice (ORCA-1783).
  const headed = groupCount > 1
  const body =
    list.shown === 0 ? (
      <p data-team-sidebar-projects-empty="" className="px-3 py-2 text-xs text-muted-foreground">
        {translate('teamSidebar.projects.none', 'No project here')}
      </p>
    ) : (
      <>
        {groups.map(([group, key, fallback, members]) =>
          members.length > 0 ? (
            <React.Fragment key={group}>
              {headed ? (
                <GroupHeader
                  group={group}
                  title={translate(key, fallback)}
                  count={members.length}
                  open
                  onToggle={null}
                />
              ) : null}
              {members.map(rowView)}
            </React.Fragment>
          ) : null
        )}
        {others.length > 0 ? (
          <>
            {/* Why always: Others folds its rows, so its heading is the control that opens them. */}
            <GroupHeader
              group="others"
              title={translate('teamSidebar.projects.group.others', 'Others')}
              count={others.length}
              open={prefs.othersOpen}
              onToggle={() =>
                updateTeamSidebarProjectPrefs((before) => ({
                  ...before,
                  othersOpen: !before.othersOpen
                }))
              }
            />
            {prefs.othersOpen ? others.map(rowView) : null}
          </>
        ) : null}
      </>
    )
  return (
    <section data-team-sidebar-section="projects">
      <div className="flex items-center pr-2">
        <div className="min-w-0 flex-1">
          <TeamSidebarSectionLabel
            title={translate('teamSidebar.projects.title', 'Projects')}
            count={
              list.filtered
                ? translate('teamSidebar.projects.of', '{{shown}} of {{total}}', {
                    shown: list.shown,
                    total: list.total
                  })
                : list.total
            }
          />
        </div>
        {manyHosts ? (
          <div className="pt-2">
            <HostFilter
              hostId={hostId}
              options={hostOptions}
              onChange={(next) =>
                updateTeamSidebarProjectPrefs((before) => ({ ...before, hostId: next }))
              }
            />
          </div>
        ) : null}
      </div>
      <div className="flex flex-col px-1">{body}</div>
    </section>
  )
}
