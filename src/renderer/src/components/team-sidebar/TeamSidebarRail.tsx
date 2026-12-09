import React from 'react'
import {
  CalendarClock,
  Files,
  FolderTree,
  ListTodo,
  Settings,
  Smartphone,
  Users,
  type LucideIcon
} from 'lucide-react'
import { useAppStore } from '@/store'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTeamSidebarStore, type TeamSidebarView } from './team-sidebar-store'
import { TEAM_SIDEBAR_RAIL_WIDTH_PX } from './team-sidebar-rail-width'
import {
  shouldShowArtifactsButton,
  shouldShowAutomationsButton,
  shouldShowMobileButton
} from '@/components/sidebar/SidebarNav'

function RailButton({
  icon: Icon,
  label,
  active,
  onClick,
  id
}: {
  icon: LucideIcon
  label: string
  active: boolean
  onClick: () => void
  id: string
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          data-team-rail={id}
          aria-label={label}
          aria-current={active ? 'page' : undefined}
          onClick={onClick}
          className={cn(
            'grid size-8 place-items-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring',
            active
              ? 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'
              : 'text-worktree-sidebar-foreground/50 hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground'
          )}
        >
          <Icon className="size-4" strokeWidth={active ? 2.25 : 1.75} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={6}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}

/** The slim icon rail beside the Team sidebar; every entry opens a surface Orca already has. */
export function TeamSidebarRail(): React.JSX.Element {
  const view = useTeamSidebarStore((s) => s.view)
  const setView = useTeamSidebarStore((s) => s.setView)
  const activeView = useAppStore((s) => s.activeView)
  const setActiveView = useAppStore((s) => s.setActiveView)
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)
  const openArtifactsPage = useAppStore((s) => s.openArtifactsPage)
  const openMobilePage = useAppStore((s) => s.openMobilePage)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  // Why: the rail honours the same Hide from sidebar choices as today's nav.
  const showAutomations = useAppStore((s) => shouldShowAutomationsButton(s.settings))
  const showArtifacts = useAppStore((s) => shouldShowArtifactsButton(s.settings))
  const showMobile = useAppStore((s) => shouldShowMobileButton(s.settings))

  // Why back to the terminal: a sidebar body is only useful beside the workspace it opens.
  const showBody = (next: TeamSidebarView): void => {
    setView(next)
    if (activeView !== 'terminal') {
      setActiveView('terminal')
    }
  }
  const onTerminal = activeView === 'terminal'

  return (
    <nav
      data-team-sidebar-rail=""
      aria-label={translate('teamSidebar.rail.label', 'Navigation')}
      style={{ width: TEAM_SIDEBAR_RAIL_WIDTH_PX }}
      className="flex shrink-0 flex-col items-center gap-1 border-r border-worktree-sidebar-border bg-worktree-sidebar py-2"
    >
      <RailButton
        id="team"
        icon={Users}
        label={translate('teamSidebar.rail.team', 'Team')}
        active={onTerminal && view === 'team'}
        onClick={() => showBody('team')}
      />
      <RailButton
        id="workspaces"
        icon={FolderTree}
        label={translate('teamSidebar.rail.workspaces', 'Workspaces')}
        active={onTerminal && view === 'workspaces'}
        onClick={() => showBody('workspaces')}
      />
      <RailButton
        id="tasks"
        icon={ListTodo}
        label={translate('auto.components.sidebar.SidebarNav.fee535205b', 'Tasks')}
        active={activeView === 'tasks'}
        onClick={() => openTaskPage()}
      />
      {showAutomations ? (
        <RailButton
          id="automations"
          icon={CalendarClock}
          label={translate('auto.components.sidebar.SidebarNav.f323383e9a', 'Automations')}
          active={activeView === 'automations'}
          onClick={openAutomationsPage}
        />
      ) : null}
      {showArtifacts ? (
        <RailButton
          id="artifacts"
          icon={Files}
          label={translate('auto.components.sidebar.SidebarNav.artifacts', 'Artifacts')}
          active={activeView === 'artifacts'}
          onClick={openArtifactsPage}
        />
      ) : null}
      {showMobile ? (
        <RailButton
          id="mobile"
          icon={Smartphone}
          label={translate('auto.components.sidebar.SidebarNav.1b5c41caee', 'Orca Lab Mobile')}
          active={activeView === 'mobile'}
          onClick={openMobilePage}
        />
      ) : null}
      <div className="flex-1" />
      <RailButton
        id="settings"
        icon={Settings}
        label={translate('auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998', 'Settings')}
        active={activeView === 'settings'}
        onClick={openSettingsPage}
      />
    </nav>
  )
}
