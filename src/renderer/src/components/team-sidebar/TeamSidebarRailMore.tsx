import React from 'react'
import { Ellipsis } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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

const LABEL = 'px-2 pb-1 pt-1.5 text-[11px] font-medium text-muted-foreground'
// Why the check on the right: the icon leads each row, as upstream's Customize menu draws it.
const PIN_ROW =
  'pl-2 pr-7 [&>span:first-child]:left-auto [&>span:first-child]:right-2 [&>span:first-child]:text-muted-foreground [&>svg]:text-muted-foreground'

function EntryLabel({ entry }: { entry: TeamSidebarRailEntry }): React.JSX.Element {
  const Icon = entry.icon
  return (
    <>
      <Icon />
      <span className="min-w-0 flex-1 truncate">{entry.label}</span>
    </>
  )
}

/** The rail's More menu, always present: a view off the rail opens from here, and every entry is kept on the rail or taken off it, as upstream's Customize menu does. */
export function TeamSidebarRailMore(): React.JSX.Element {
  const [open, setOpen] = React.useState(false)
  const pluginPanels = useEnabledPluginNavPanels()
  const onPluginPage = useAppStore((s) => s.activeView === 'plugin')
  const { entries, setPinned } = useTeamSidebarRailEntries()
  const pluginBadge = pluginPanels.some((panel) => (panel.badgeCount ?? 0) > 0)
  const label = translate('teamSidebar.rail.more', 'More')
  const offRail = entries.filter((entry) => !entry.pinned)
  const offRailActive = offRail.some((entry) => entry.active)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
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
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={6}>
          {label}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        side="right"
        align="start"
        sideOffset={6}
        data-team-rail-more=""
        className="w-52"
        // Why no refocus: focus back on More opens its tooltip over the page and takes the page's first Escape.
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        {offRail.length > 0 ? (
          <>
            <DropdownMenuLabel className={LABEL}>
              {translate('teamSidebar.rail.offRail', 'Open')}
            </DropdownMenuLabel>
            {offRail.map((entry) => (
              <DropdownMenuItem
                key={entry.id}
                data-team-rail-open={entry.id}
                aria-current={entry.active ? 'page' : undefined}
                onSelect={() => entry.open()}
              >
                <EntryLabel entry={entry} />
                {entry.badgeCount !== undefined && entry.badgeCount > 0 ? (
                  <span className="shrink-0 rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-foreground">
                    {formatPluginNavBadgeCount(entry.badgeCount)}
                  </span>
                ) : null}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuLabel className={LABEL}>
          {translate('teamSidebar.rail.customize', 'On the rail')}
        </DropdownMenuLabel>
        {entries.map((entry) => (
          <DropdownMenuCheckboxItem
            key={entry.id}
            data-team-rail-entry={entry.id}
            data-team-rail-pin={entry.id}
            checked={entry.pinned}
            onCheckedChange={(next) => setPinned(entry.id, next === true)}
            // Why keep it open: choosing what stays on the rail is done in place, as in upstream's menu.
            onSelect={(event) => event.preventDefault()}
            className={PIN_ROW}
          >
            <EntryLabel entry={entry} />
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
