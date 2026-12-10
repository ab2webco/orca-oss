import type React from 'react'
import type { LucideProps } from 'lucide-react'
import {
  Bell,
  CalendarClock,
  Files,
  FolderTree,
  LayoutDashboard,
  ListTodo,
  Search,
  Settings,
  Smartphone,
  Users
} from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { useEnabledPluginNavPanels } from '@/components/plugins/plugin-surface-pages'
import { resolvePluginPanelIcon } from '@/components/right-sidebar/plugin-panel-icon'
import {
  shouldShowAgentDashboardButton,
  shouldShowAgentsButton
} from '@/components/sidebar/sidebar-nav-visibility'
import { useTeamSidebarStore, useTeamSidebarView, type TeamSidebarView } from './team-sidebar-store'
import { railEntryPinPatch, railEntryPinned } from './team-sidebar-rail-entries'

export type TeamSidebarRailEntry = {
  id: string
  label: string
  icon: React.ComponentType<LucideProps>
  active: boolean
  pinned: boolean
  /** A plugin page's own counter, shown on its row and its rail icon. */
  badgeCount?: number
  open: () => void
}

/** Every rail destination in rail order, each with whether the person keeps it on the rail. */
export function useTeamSidebarRailEntries(): {
  entries: TeamSidebarRailEntry[]
  setPinned: (id: string, pinned: boolean) => void
} {
  const view = useTeamSidebarView()
  const setView = useTeamSidebarStore((s) => s.setView)
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const activeView = useAppStore((s) => s.activeView)
  const activePluginTabKey = useAppStore((s) => s.activePluginNavTabKey)
  const setActiveView = useAppStore((s) => s.setActiveView)
  const openModal = useAppStore((s) => s.openModal)
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const openActivityPage = useAppStore((s) => s.openActivityPage)
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)
  const openArtifactsPage = useAppStore((s) => s.openArtifactsPage)
  const openMobilePage = useAppStore((s) => s.openMobilePage)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const openPluginNavPage = useAppStore((s) => s.openPluginNavPage)
  const pluginPanels = useEnabledPluginNavPanels()
  const dashboardDrawerOpen = useAppStore((s) => s.agentDashboardDrawerOpen)
  const setDashboardDrawerOpen = useAppStore((s) => s.setAgentDashboardDrawerOpen)
  const pins = settings ?? {}
  const onTerminal = activeView === 'terminal'
  // Why back to the terminal: a sidebar body is only useful beside the workspace it opens.
  const showBody = (next: TeamSidebarView): void => {
    setView(next)
    if (!onTerminal) {
      setActiveView('terminal')
    }
  }
  const entry = (
    id: string,
    label: string,
    icon: TeamSidebarRailEntry['icon'],
    active: boolean,
    open: () => void
  ): TeamSidebarRailEntry => ({ id, label, icon, active, open, pinned: railEntryPinned(id, pins) })

  const entries: TeamSidebarRailEntry[] = [
    entry(
      'team',
      translate('teamSidebar.rail.team', 'Team'),
      Users,
      onTerminal && view === 'team',
      () => showBody('team')
    ),
    entry(
      'workspaces',
      translate('teamSidebar.rail.workspaces', 'Workspaces'),
      FolderTree,
      onTerminal && view === 'workspaces',
      () => showBody('workspaces')
    ),
    entry(
      'search',
      translate('auto.components.sidebar.SidebarNav.80611a8b10', 'Search'),
      Search,
      false,
      () => openModal('worktree-palette')
    ),
    entry(
      'tasks',
      translate('auto.components.sidebar.SidebarNav.fee535205b', 'Tasks'),
      ListTodo,
      activeView === 'tasks',
      () => openTaskPage()
    ),
    ...(shouldShowAgentsButton(settings)
      ? [
          entry(
            'activity',
            translate('teamSidebar.rail.activity', 'Activity'),
            Bell,
            activeView === 'activity',
            openActivityPage
          )
        ]
      : []),
    entry(
      'automations',
      translate('auto.components.sidebar.SidebarNav.f323383e9a', 'Automations'),
      CalendarClock,
      activeView === 'automations',
      openAutomationsPage
    ),
    entry(
      'artifacts',
      translate('auto.components.sidebar.SidebarNav.artifacts', 'Artifacts'),
      Files,
      activeView === 'artifacts',
      openArtifactsPage
    ),
    entry(
      'mobile',
      translate('auto.components.sidebar.SidebarNav.1b5c41caee', 'Orca Lab Mobile'),
      Smartphone,
      activeView === 'mobile',
      openMobilePage
    ),
    ...(shouldShowAgentDashboardButton(settings)
      ? [
          entry(
            'dashboard',
            translate('dashboard.sidebar.label', 'Agent Dashboard'),
            LayoutDashboard,
            dashboardDrawerOpen,
            () => {
              if (settings?.experimentalAgentDashboardMode === 'popout') {
                void window.api.dashboard.openPopout()
              } else {
                setDashboardDrawerOpen(!dashboardDrawerOpen)
              }
            }
          )
        ]
      : []),
    ...pluginPanels.map((panel) => ({
      // Why the panel title as label: plugin titles come from their manifests, not the app catalog.
      ...entry(
        `plugin:${panel.tabKey}`,
        panel.title,
        resolvePluginPanelIcon(panel),
        activeView === 'plugin' && activePluginTabKey === panel.tabKey,
        () => openPluginNavPage(panel.tabKey)
      ),
      badgeCount: panel.badgeCount
    })),
    entry(
      'settings',
      translate('auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998', 'Settings'),
      Settings,
      activeView === 'settings',
      openSettingsPage
    )
  ]
  return {
    entries,
    setPinned: (id, pinned) => void updateSettings(railEntryPinPatch(id, pinned, pins))
  }
}
