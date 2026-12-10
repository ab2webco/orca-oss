import React from 'react'
import { Ellipsis } from 'lucide-react'
import { useAppStore } from '@/store'
import { lazyWithRetry } from '@/lib/lazy-with-retry'
import { translate } from '@/i18n/i18n'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'
import { formatPluginNavBadgeCount } from '../../../../shared/plugins/plugin-nav-badge'
import { useEnabledPluginNavPanels } from '@/components/plugins/plugin-surface-pages'
import {
  RAIL_ICON_CLASS,
  RAIL_ICON_STROKE,
  RailBadge,
  railButtonClassName
} from './team-sidebar-rail-button'
import {
  useTeamSidebarRailEntries,
  type TeamSidebarRailEntry
} from './use-team-sidebar-rail-entries'

// Why lazy: the dashboard's bucket counts stay out of the main renderer until More opens.
const AgentDashboardSidebarEntry = lazyWithRetry(
  () => import('@/components/sidebar/AgentDashboardSidebarEntry')
)

function RailMoreRow({
  entry,
  onOpen,
  onPin,
  opener = null
}: {
  entry: TeamSidebarRailEntry
  onOpen: () => void
  onPin: (pinned: boolean) => void
  /** Its own opening row, for an entry that draws more than a label (the dashboard's counts). */
  opener?: React.ReactNode
}): React.JSX.Element {
  const Icon = entry.icon
  const pinLabel = translate('teamSidebar.rail.pin', 'Show {{name}} on the rail', {
    name: entry.label
  })
  return (
    <div data-team-rail-entry={entry.id} className="flex items-center gap-1">
      {opener ? (
        <div className="min-w-0 flex-1" onClick={onOpen}>
          {opener}
        </div>
      ) : (
        <button
          type="button"
          onClick={onOpen}
          aria-current={entry.active ? 'page' : undefined}
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium transition-colors',
            entry.active
              ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
              : 'text-worktree-sidebar-foreground/80 hover:bg-worktree-sidebar-foreground/8'
          )}
        >
          <Icon className="size-4 shrink-0 text-worktree-sidebar-foreground/50" />
          <span className="min-w-0 flex-1 truncate">{entry.label}</span>
          {entry.badgeCount !== undefined && entry.badgeCount > 0 ? (
            <span className="shrink-0 rounded-full bg-primary px-1.5 py-px text-[10px] font-semibold text-primary-foreground">
              {formatPluginNavBadgeCount(entry.badgeCount)}
            </span>
          ) : null}
        </button>
      )}
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="grid size-7 shrink-0 place-items-center">
            <Checkbox
              data-team-rail-pin={entry.id}
              aria-label={pinLabel}
              checked={entry.pinned}
              onCheckedChange={(next) => onPin(next === true)}
            />
          </span>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={6}>
          {pinLabel}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

/** The rail's More menu, always present: every destination opens from here, and its box keeps it on the rail or off it, as upstream's Customize menu does. */
export function TeamSidebarRailMore(): React.JSX.Element {
  const [open, setOpen] = React.useState(false)
  const pluginPanels = useEnabledPluginNavPanels()
  const onPluginPage = useAppStore((s) => s.activeView === 'plugin')
  const { entries, setPinned } = useTeamSidebarRailEntries()
  const pluginBadge = pluginPanels.some((panel) => (panel.badgeCount ?? 0) > 0)
  const label = translate('teamSidebar.rail.more', 'More')
  const offRailActive = entries.some((entry) => entry.active && !entry.pinned)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-team-rail="more"
              aria-label={label}
              aria-current={offRailActive || (onPluginPage && !open) ? 'page' : undefined}
              className={railButtonClassName(open || offRailActive)}
            >
              <Ellipsis className={RAIL_ICON_CLASS} strokeWidth={RAIL_ICON_STROKE} />
              <RailBadge count={pluginBadge && !open ? 'dot' : null} tone="neutral" />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={6}>
          {label}
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={6}
        data-team-rail-more=""
        className="w-60 bg-worktree-sidebar p-1.5"
        // Why no refocus: focus back on More opens its tooltip over the page and takes the page's first Escape.
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div className="flex flex-col gap-0.5">
          <p className="px-2 pb-0.5 pt-1 text-[11px] font-medium text-muted-foreground">
            {translate('teamSidebar.rail.customize', 'On the rail')}
          </p>
          {entries.map((entry) => (
            <RailMoreRow
              key={entry.id}
              entry={entry}
              // Why close only on open: pinning is a choice made in place, as in upstream's menu.
              onOpen={() => {
                setOpen(false)
                if (entry.id !== 'dashboard') {
                  entry.open()
                }
              }}
              opener={
                entry.id === 'dashboard' ? (
                  <React.Suspense fallback={null}>
                    <AgentDashboardSidebarEntry />
                  </React.Suspense>
                ) : null
              }
              onPin={(pinned) => setPinned(entry.id, pinned)}
            />
          ))}
        </div>
      </PopoverContent>
    </Popover>
  )
}
