import React from 'react'
import { Ellipsis } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { lazyWithRetry } from '@/lib/lazy-with-retry'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { shouldShowAgentDashboardButton } from '@/components/sidebar/sidebar-nav-visibility'
import { PluginNavSidebarEntries } from '@/components/sidebar/PluginNavSidebarEntries'
import { useEnabledPluginNavPanels } from '@/components/plugins/plugin-surface-pages'
import {
  RAIL_ICON_CLASS,
  RAIL_ICON_STROKE,
  RailBadge,
  railButtonClassName
} from './team-sidebar-rail-button'

const AgentDashboardSidebarEntry = lazyWithRetry(
  () => import('@/components/sidebar/AgentDashboardSidebarEntry')
)

/** The rail's More menu: plugin pages and the agent dashboard, as upstream's rail does; absent when it would be empty. */
export function TeamSidebarRailMore(): React.JSX.Element | null {
  const [open, setOpen] = React.useState(false)
  const showAgentDashboard = useAppStore((s) => shouldShowAgentDashboardButton(s.settings))
  const pluginPanels = useEnabledPluginNavPanels()
  const onPluginPage = useAppStore((s) => s.activeView === 'plugin')
  if (!showAgentDashboard && pluginPanels.length === 0) {
    return null
  }
  const pluginBadge = pluginPanels.some((panel) => (panel.badgeCount ?? 0) > 0)
  const label = translate('teamSidebar.rail.more', 'More')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              data-team-rail="more"
              aria-label={label}
              aria-current={onPluginPage ? 'page' : undefined}
              className={railButtonClassName(open || onPluginPage)}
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
        className="w-56 bg-worktree-sidebar p-1.5"
        // Why close on click: each entry opens a page, and the menu should not stay over it.
        onClick={() => setOpen(false)}
        // Why no refocus: focus back on More opens its tooltip over the page and takes the page's first Escape.
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div className="flex flex-col gap-0.5">
          {showAgentDashboard ? (
            <React.Suspense fallback={null}>
              <AgentDashboardSidebarEntry />
            </React.Suspense>
          ) : null}
          <PluginNavSidebarEntries />
        </div>
      </PopoverContent>
    </Popover>
  )
}
