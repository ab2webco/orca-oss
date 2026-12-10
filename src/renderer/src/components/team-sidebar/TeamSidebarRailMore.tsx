import React from 'react'
import { Ellipsis } from 'lucide-react'
import { useAppStore } from '@/store'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { lazyWithRetry } from '@/lib/lazy-with-retry'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { shouldShowAgentDashboardButton } from '@/components/sidebar/SidebarNav'
import { SetupGuideSidebarEntry } from '@/components/sidebar/SetupGuideSidebarEntry'
import { PluginNavSidebarEntries } from '@/components/sidebar/PluginNavSidebarEntries'

const AgentDashboardSidebarEntry = lazyWithRetry(
  () => import('@/components/sidebar/AgentDashboardSidebarEntry')
)

/** The rail's More menu: the old nav's remaining entries (setup guide, agent dashboard, plugins), as upstream's rail does. */
export function TeamSidebarRailMore(): React.JSX.Element {
  const [open, setOpen] = React.useState(false)
  const showAgentDashboard = useAppStore((s) => shouldShowAgentDashboardButton(s.settings))
  const label = translate('teamSidebar.rail.more', 'More')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-team-rail="more"
          aria-label={label}
          title={label}
          className={cn(
            'grid size-7 place-items-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring',
            open
              ? 'bg-worktree-sidebar-foreground/10 text-worktree-sidebar-foreground'
              : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/5 hover:text-worktree-sidebar-foreground'
          )}
        >
          <Ellipsis className="size-[18px]" strokeWidth={1.5} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={6}
        data-team-rail-more=""
        className="w-56 bg-worktree-sidebar p-1.5"
        // Why close on click: each entry opens a page, and the menu should not stay over it.
        onClick={() => setOpen(false)}
      >
        <div className="flex flex-col gap-0.5">
          <SetupGuideSidebarEntry />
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
