import React from 'react'
import {
  Bell,
  CalendarClock,
  Files,
  FolderTree,
  ListTodo,
  Search,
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
import { TeamSidebarRailMore } from './TeamSidebarRailMore'
import {
  shouldShowAgentsButton,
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
          // Why foreground/10, not the accent: the accent sits almost on the sidebar fill, so the active item read as stuck.
          className={cn(
            'grid size-7 place-items-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring',
            active
              ? 'bg-worktree-sidebar-foreground/10 text-worktree-sidebar-foreground'
              : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/5 hover:text-worktree-sidebar-foreground'
          )}
        >
          <Icon className="size-[18px]" strokeWidth={1.5} />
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
  const openActivityPage = useAppStore((s) => s.openActivityPage)
  const openModal = useAppStore((s) => s.openModal)
  // Why: the rail honours the same Hide from sidebar choices as today's nav.
  const showAgents = useAppStore((s) => shouldShowAgentsButton(s.settings))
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
      className="flex shrink-0 flex-col items-center gap-3 border-r border-worktree-sidebar-border bg-worktree-sidebar py-2.5"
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
        id="search"
        icon={Search}
        label={translate('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')}
        active={false}
        onClick={() => openModal('worktree-palette')}
      />
      <RailButton
        id="tasks"
        icon={ListTodo}
        label={translate('auto.components.sidebar.SidebarNav.fee535205b', 'Tasks')}
        active={activeView === 'tasks'}
        onClick={() => openTaskPage()}
      />
      {showAgents ? (
        <RailButton
          id="agents"
          icon={Bell}
          label={translate('auto.components.sidebar.SidebarNav.9c95e1ce91', 'Agents')}
          active={activeView === 'activity'}
          onClick={openActivityPage}
        />
      ) : null}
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
      <TeamSidebarRailMore />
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
