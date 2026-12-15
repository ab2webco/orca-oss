import React, { useMemo, useState } from 'react'
import { Check, ChevronDown, ChevronRight, Search, Server, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import {
  TEAM_SIDEBAR_PROJECT_CHIPS,
  type TeamSidebarProjectChip
} from '../../../../shared/team-sidebar-project-prefs'
import { TeamSidebarSectionLabel } from './team-sidebar-sections'
import { teamSidebarChipCounts, teamSidebarProjectList } from './team-sidebar-project-list'
import {
  updateTeamSidebarProjectPrefs,
  useTeamSidebarProjectPrefs
} from './team-sidebar-project-prefs-store'
import { TeamSidebarProjectRowView } from './team-sidebar-project-row'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'
import type { TeamSidebarLive } from './team-sidebar-live'

// Why: below this the four chips and the host label no longer fit one line (the 220 px minimum).
const NARROW_SIDEBAR_PX = 250

const CHIP_LABEL: Record<TeamSidebarProjectChip, [string, string]> = {
  all: ['teamSidebar.projects.chip.all', 'All'],
  active: ['teamSidebar.projects.chip.active', 'Active'],
  lead: ['teamSidebar.projects.chip.lead', 'With lead'],
  recent: ['teamSidebar.projects.chip.recent', 'Recent']
}

// SidebarFilter's pill, with the rail's on-state fill.
const CHIP =
  'flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'
const CHIP_ON =
  'bg-worktree-sidebar-foreground/10 text-foreground hover:bg-worktree-sidebar-foreground/10'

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
  narrow,
  onChange
}: {
  hostId: string | null
  options: readonly HostOption[]
  narrow: boolean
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
          {narrow && !chosen ? null : <span className="max-w-16 truncate">{label}</span>}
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
 * Projects by what happens in them: search, a host filter and chips over Pinned, Active now, Recent and
 * Others, each choice kept across restarts (ORCA-1757, the owner-approved prototype).
 */
export function TeamSidebarProjectsSection({
  rows,
  live,
  currentKey,
  now,
  onSelect
}: {
  rows: readonly TeamSidebarProjectRow[]
  live: TeamSidebarLive
  currentKey: string | null
  now: number
  onSelect: (row: TeamSidebarProjectRow) => void
}): React.JSX.Element | null {
  const prefs = useTeamSidebarProjectPrefs()
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set())
  const narrow = useAppStore((s) => s.sidebarWidth) < NARROW_SIDEBAR_PX
  const hostOptions = useMemo(() => hostOptionsOf(rows), [rows])
  // Why: a saved host that holds no project now reads as All hosts, never as an empty list.
  const hostId = hostOptions.some((one) => one.hostId === prefs.hostId) ? prefs.hostId : null
  const list = useMemo(
    () =>
      teamSidebarProjectList(rows, { chip: prefs.chip, hostId, query, pinned: prefs.pinned }, now),
    [hostId, now, prefs.chip, prefs.pinned, query, rows]
  )
  const chipCounts = useMemo(() => teamSidebarChipCounts(rows, hostId, now), [hostId, now, rows])
  // Why: with no project the empty state above already says so and offers Add project.
  if (rows.length === 0) {
    return null
  }
  const pinned = new Set(prefs.pinned)
  const rowView = (row: TeamSidebarProjectRow): React.JSX.Element => (
    <TeamSidebarProjectRowView
      key={row.key}
      row={row}
      live={live}
      current={row.key === currentKey}
      expanded={expanded.has(row.key)}
      pinned={pinned.has(row.key)}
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
  const searching = query.trim() !== ''
  const asRows = list.body.kind === 'flat' ? list.body.rows : null
  let body: React.ReactNode
  if (asRows) {
    body =
      asRows.length === 0 ? (
        <p data-team-sidebar-projects-empty="" className="px-3 py-2 text-xs text-muted-foreground">
          {searching
            ? translate('teamSidebar.projects.noMatch', 'No project matches “{{query}}”', {
                query: query.trim()
              })
            : translate('teamSidebar.projects.none', 'No project here')}
        </p>
      ) : (
        asRows.map(rowView)
      )
  } else if (list.body.kind === 'groups') {
    const groups: [string, string, string, TeamSidebarProjectRow[]][] = [
      ['pinned', 'teamSidebar.projects.group.pinned', 'Pinned', list.body.pinned],
      ['active', 'teamSidebar.projects.group.active', 'Active now', list.body.active],
      ['recent', 'teamSidebar.projects.group.recent', 'Recent', list.body.recent]
    ]
    const others = list.body.others
    body = (
      <>
        {groups.map(([group, key, fallback, members]) =>
          members.length > 0 ? (
            <React.Fragment key={group}>
              <GroupHeader
                group={group}
                title={translate(key, fallback)}
                count={members.length}
                open
                onToggle={null}
              />
              {members.map(rowView)}
            </React.Fragment>
          ) : null
        )}
        {others.length > 0 ? (
          <>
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
  }
  return (
    <section data-team-sidebar-section="projects">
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
      <div className="flex flex-col gap-1.5 px-2 pb-1">
        <div className="flex min-w-0 items-center gap-1">
          <div className="relative flex min-w-0 flex-1 items-center">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              data-team-sidebar-project-search=""
              aria-label={translate('teamSidebar.projects.search', 'Search projects')}
              placeholder={translate('teamSidebar.projects.search', 'Search projects')}
              className="h-7 border-worktree-sidebar-border bg-background pl-7 text-xs"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setQuery('')
                }
              }}
            />
            {searching ? (
              <button
                type="button"
                aria-label={translate('teamSidebar.projects.clearSearch', 'Clear search')}
                onClick={() => setQuery('')}
                className="absolute right-1 grid size-5 place-items-center rounded-sm text-muted-foreground hover:text-foreground"
              >
                <X className="size-3" />
              </button>
            ) : null}
          </div>
          <HostFilter
            hostId={hostId}
            options={hostOptions}
            narrow={narrow}
            onChange={(next) =>
              updateTeamSidebarProjectPrefs((before) => ({ ...before, hostId: next }))
            }
          />
        </div>
        <div
          className={cn('flex flex-wrap', narrow ? 'gap-0.5' : 'gap-1')}
          role="radiogroup"
          aria-label={translate('teamSidebar.projects.chips', 'Show projects')}
        >
          {TEAM_SIDEBAR_PROJECT_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              role="radio"
              aria-checked={prefs.chip === chip}
              data-team-sidebar-project-chip={chip}
              title={`${translate(CHIP_LABEL[chip][0], CHIP_LABEL[chip][1])} · ${
                chipCounts[chip] === 1
                  ? translate('teamSidebar.projects.countOne', '1 project')
                  : translate('teamSidebar.projects.countMany', '{{count}} projects', {
                      count: chipCounts[chip]
                    })
              }`}
              onClick={() => updateTeamSidebarProjectPrefs((before) => ({ ...before, chip }))}
              className={cn(CHIP, narrow && 'px-1.5', prefs.chip === chip && CHIP_ON)}
            >
              {translate(CHIP_LABEL[chip][0], CHIP_LABEL[chip][1])}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col px-1">{body}</div>
    </section>
  )
}
