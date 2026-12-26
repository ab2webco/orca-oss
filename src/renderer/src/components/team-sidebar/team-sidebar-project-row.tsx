import React from 'react'
import { ChevronRight, Crown, Folder, FolderPlus, Pin, PinOff } from 'lucide-react'
import { useAppStore } from '@/store'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { StatusDot } from '@/components/StatusDot'
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'
import { teamAgeText } from '@/components/team-panel/team-card-text'
import { ROW_BUTTON, ROW_CURRENT } from './team-sidebar-sections'
import { TeamSidebarAgentTabs } from './team-sidebar-agent-tabs'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'
import type { TeamSidebarLive } from './team-sidebar-live'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'

const countText = (count: number, one: [string, string], many: [string, string]): string =>
  count === 1 ? translate(one[0], one[1]) : translate(many[0], many[1], { count })

/** `orca-oss` then `12 workspaces: This Mac 6 · m1 4 · imac 2`: the count the row no longer shows. */
export function teamSidebarProjectTitle(
  row: Pick<TeamSidebarProjectRow, 'name' | 'hosts' | 'workspaceCount'>
): string {
  const workspaces = countText(
    row.workspaceCount,
    ['teamSidebar.projects.workspacesOne', '1 workspace'],
    ['teamSidebar.projects.workspacesMany', '{{count}} workspaces']
  )
  const perHost = row.hosts.map((host) => `${host.label} ${host.count}`).join(' · ')
  return `${row.name}\n${workspaces}: ${perHost}`
}

/** The workspaces of a project that hold a live agent here, with the host each opens on. */
export function liveWorktreesOf(
  row: Pick<TeamSidebarProjectRow, 'worktrees'>,
  live: TeamSidebarLive
): { id: string; hostId: string }[] {
  return row.worktrees.filter((one) => live.byWorktree.has(one.id))
}

/**
 * A project as it is now: its hosts, a working spinner with how many work, a needs-you mark with its
 * count, or the age of its last activity. Without a lead it opens to its agent tabs (ORCA-1757).
 */
export function TeamSidebarProjectRowView({
  row,
  live,
  current,
  expanded,
  pinned,
  showHosts = true,
  now,
  onSelect,
  onToggle,
  onPin
}: {
  row: TeamSidebarProjectRow
  live: TeamSidebarLive
  current: boolean
  expanded: boolean
  pinned: boolean
  /** False when every listed project is on one host, so the line would repeat it on each row. */
  showHosts?: boolean
  now: number
  onSelect: () => void
  onToggle: () => void
  onPin: () => void
}): React.JSX.Element {
  const tabs = row.hasLead ? [] : liveWorktreesOf(row, live)
  const tabCount = tabs.reduce((sum, one) => {
    const count = live.byWorktree.get(one.id)
    return sum + (count ? count.working + count.waiting : 0)
  }, 0)
  const expandable = tabCount > 0
  const open = expandable && expanded
  const pinLabel = pinned
    ? translate('teamSidebar.projects.unpin', 'Unpin')
    : translate('teamSidebar.projects.pin', 'Pin to top')
  const hostLine = [
    // Why only other hosts: "This computer" under almost every row said nothing (ORCA-1783).
    ...(showHosts
      ? row.hosts
          .filter((host) => host.hostId !== LOCAL_EXECUTION_HOST_ID)
          .map((host) => host.label)
      : []),
    ...(expandable && !open
      ? [
          countText(
            tabCount,
            ['teamSidebar.projects.tabsOne', '1 tab'],
            ['teamSidebar.projects.tabsMany', '{{count}} tabs']
          )
        ]
      : [])
  ].join(' · ')
  const addHereLabel = translate('teamSidebar.projects.addHere', 'Add on this computer')
  return (
    <div className="group/row relative" data-team-sidebar-project-row={row.key}>
      <button
        type="button"
        data-team-sidebar-project={row.repoId}
        data-current={current ? 'true' : undefined}
        onClick={onSelect}
        title={teamSidebarProjectTitle(row)}
        className={cn(
          ROW_BUTTON,
          'flex min-h-7 items-center gap-2 py-1 text-[12.5px]',
          current && ROW_CURRENT
        )}
      >
        {/* Why the chevron takes the folder's place: a tree row, no extra gutter at 220 px. */}
        {expandable ? (
          <span className="mt-0.5 size-3.5 shrink-0 self-start" />
        ) : (
          <Folder className="mt-0.5 size-3.5 shrink-0 self-start text-muted-foreground" />
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1">
            <span className="truncate font-medium text-foreground">{row.name}</span>
            {row.hasLead ? (
              <Crown
                className="size-3 shrink-0 text-muted-foreground"
                aria-label={translate('teamSidebar.projects.hasLead', 'Has a lead')}
              />
            ) : null}
          </span>
          {hostLine ? (
            <span
              data-team-sidebar-project-hosts=""
              className="truncate text-[11px] text-muted-foreground"
            >
              {hostLine}
            </span>
          ) : null}
        </span>
        <span
          data-team-sidebar-project-live=""
          className="flex shrink-0 items-center gap-2 self-start pt-0.5 text-[11px] tabular-nums text-muted-foreground group-focus-within/row:invisible group-hover/row:invisible"
        >
          {row.working > 0 ? (
            <span
              data-team-sidebar-project-working={row.working}
              className="flex items-center gap-1"
              title={translate('teamSidebar.projects.working', '{{count}} working', {
                count: row.working
              })}
            >
              <StatusDot tone="info" glyph="spinner" />
              {row.working}
            </span>
          ) : null}
          {row.needsYou > 0 ? (
            <span
              data-team-sidebar-project-needs-you={row.needsYou}
              className="flex items-center gap-1 text-status-attention"
              title={countText(
                row.needsYou,
                ['teamSidebar.agent.needsYouOne', '1 needs you'],
                ['teamSidebar.agent.needsYouMany', '{{count}} need you']
              )}
            >
              <TeamStatusMark status="attention" />
              {row.needsYou}
            </span>
          ) : null}
          {row.working === 0 && row.needsYou === 0 && row.lastActivityAt > 0 ? (
            <span>{teamAgeText(row.lastActivityAt, now)}</span>
          ) : null}
        </span>
      </button>
      {expandable ? (
        <button
          type="button"
          aria-expanded={open}
          data-team-sidebar-project-toggle={row.key}
          aria-label={
            open
              ? translate('teamSidebar.projects.hideTabs', 'Hide agent tabs')
              : translate('teamSidebar.projects.showTabs', 'Show agent tabs')
          }
          onClick={onToggle}
          className="absolute left-2 top-1.5 flex size-4 items-center justify-center rounded-sm text-muted-foreground hover:bg-worktree-sidebar-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-worktree-sidebar-ring"
        >
          <ChevronRight
            className={cn('size-3 transition-transform duration-150', open && 'rotate-90')}
            aria-hidden
          />
        </button>
      ) : null}
      <div className="absolute right-2 top-1 hidden group-focus-within/row:flex group-hover/row:flex">
        {row.localRepoId === null ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            data-team-sidebar-project-add-here=""
            aria-label={addHereLabel}
            title={addHereLabel}
            className="size-5 text-muted-foreground"
            onClick={() => useAppStore.getState().openModal('add-repo')}
          >
            <FolderPlus className="size-3" />
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          data-team-sidebar-project-pin={pinned ? 'pinned' : 'unpinned'}
          aria-label={pinLabel}
          title={pinLabel}
          className="size-5 text-muted-foreground"
          onClick={onPin}
        >
          {pinned ? <PinOff className="size-3" /> : <Pin className="size-3" />}
        </Button>
      </div>
      {open ? (
        <div data-team-sidebar-project-tabs={row.key} className="flex flex-col pb-0.5 pl-6 pr-1">
          {tabs.map((one) => (
            <TeamSidebarAgentTabs
              key={one.id}
              worktreeId={one.id}
              hostId={one.hostId}
              show="live"
              now={now}
            />
          ))}
        </div>
      ) : null}
    </div>
  )
}
