import React from 'react'
import { Bell, CalendarClock, Files, FolderTree, Search, Smartphone, Users } from 'lucide-react'
import { useAppStore } from '@/store'
import { useShortcutKeyComboDetails } from '@/hooks/useShortcutLabel'
import { translate } from '@/i18n/i18n'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { useActivityUnreadCount } from '@/components/activity/useActivityUnreadCount'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { useHasGameLeadHandle } from '@/components/team-panel/game-lead-handles'
import {
  shouldShowAgentsButton,
  shouldShowArtifactsButton,
  shouldShowAutomationsButton,
  shouldShowMobileButton
} from '@/components/sidebar/sidebar-nav-visibility'
import { HideSidebarMenu } from '@/components/sidebar/sidebar-nav-controls'
import { useMobileSidebarOnboardingBadge } from '@/components/sidebar/mobile-sidebar-onboarding-badge'
import { SidebarSettingsHelpMenu } from '@/components/sidebar/SidebarSettingsHelpMenu'
import { useTeamSidebarStore, useTeamSidebarView, type TeamSidebarView } from './team-sidebar-store'
import { TEAM_SIDEBAR_RAIL_WIDTH_PX } from './team-sidebar-rail-width'
import { TeamSidebarRailMore } from './TeamSidebarRailMore'
import { TeamSidebarRailTasks } from './TeamSidebarRailTasks'
import { RailBadge, RailButton } from './team-sidebar-rail-button'
import { useTeamSidebarQuestions } from './use-team-sidebar-questions'

/** The open owner questions on the Team icon; mounted only while a lead runs, so no read starts without one. */
function TeamNeedsYouBadge(): React.JSX.Element | null {
  const { section } = useTeamPanelModel({ background: true })
  const team = section.kind === 'ready' && section.value.kind === 'team' ? section.value : null
  const { questions } = useTeamSidebarQuestions(team?.lead.worktreeId ?? null)
  return <RailBadge count={questions.length} tone="attention" />
}

/** A rail entry the person can hide from its right-click menu, as the old nav rows could. */
function Hideable({
  onHide,
  children
}: {
  onHide: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <HideSidebarMenu onHide={onHide} />
    </ContextMenu>
  )
}

/** The slim icon rail left of the sidebar panel; it carries every entry of the old nav, and exactly one item is marked. */
export function TeamSidebarRail(): React.JSX.Element {
  const view = useTeamSidebarView()
  const setView = useTeamSidebarStore((s) => s.setView)
  const hasLead = useHasGameLeadHandle()
  const activeView = useAppStore((s) => s.activeView)
  const setActiveView = useAppStore((s) => s.setActiveView)
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)
  const openArtifactsPage = useAppStore((s) => s.openArtifactsPage)
  const openActivityPage = useAppStore((s) => s.openActivityPage)
  const openMobilePage = useAppStore((s) => s.openMobilePage)
  const openModal = useAppStore((s) => s.openModal)
  const updateSettings = useAppStore((s) => s.updateSettings)
  // Why: the rail honours the same Hide from sidebar choices as the old nav.
  const showActivity = useAppStore((s) => shouldShowAgentsButton(s.settings))
  const showAutomations = useAppStore((s) => shouldShowAutomationsButton(s.settings))
  const showArtifacts = useAppStore((s) => shouldShowArtifactsButton(s.settings))
  const showMobile = useAppStore((s) => shouldShowMobileButton(s.settings))
  const activityUnread = useActivityUnreadCount(showActivity, 'sidebar-badge')
  const mobileBadge = useMobileSidebarOnboardingBadge(showMobile)

  // Why back to the terminal: a sidebar body is only useful beside the workspace it opens.
  const showBody = (next: TeamSidebarView): void => {
    setView(next)
    if (activeView !== 'terminal') {
      setActiveView('terminal')
    }
  }
  const onTerminal = activeView === 'terminal'
  const [teamShortcut] = useShortcutKeyComboDetails('team.showTeam')
  const [workspacesShortcut] = useShortcutKeyComboDetails('team.showWorkspaces')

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
        shortcut={teamShortcut}
        onClick={() => showBody('team')}
        badge={hasLead ? <TeamNeedsYouBadge /> : null}
      />
      <RailButton
        id="workspaces"
        icon={FolderTree}
        label={translate('teamSidebar.rail.workspaces', 'Workspaces')}
        active={onTerminal && view === 'workspaces'}
        shortcut={workspacesShortcut}
        onClick={() => showBody('workspaces')}
      />
      <RailButton
        id="search"
        icon={Search}
        label={translate('auto.components.sidebar.SidebarNav.80611a8b10', 'Search')}
        active={false}
        onClick={() => openModal('worktree-palette')}
      />
      <TeamSidebarRailTasks />
      {showActivity ? (
        <RailButton
          id="activity"
          icon={Bell}
          label={translate('teamSidebar.rail.activity', 'Activity')}
          // Why the count in the name: the old nav row read "Agents 3" to a screen reader.
          aria-label={
            activityUnread > 0
              ? `${translate('teamSidebar.rail.activity', 'Activity')} ${activityUnread}`
              : undefined
          }
          active={activeView === 'activity'}
          onClick={openActivityPage}
          badge={<RailBadge count={activityUnread} tone="neutral" />}
        />
      ) : null}
      {showAutomations ? (
        <Hideable onHide={() => void updateSettings({ showAutomationsButton: false })}>
          <RailButton
            id="automations"
            icon={CalendarClock}
            label={translate('auto.components.sidebar.SidebarNav.f323383e9a', 'Automations')}
            active={activeView === 'automations'}
            onClick={openAutomationsPage}
          />
        </Hideable>
      ) : null}
      {showArtifacts ? (
        <Hideable onHide={() => void updateSettings({ showArtifactsButton: false })}>
          <RailButton
            id="artifacts"
            icon={Files}
            label={translate('auto.components.sidebar.SidebarNav.artifacts', 'Artifacts')}
            active={activeView === 'artifacts'}
            onClick={openArtifactsPage}
          />
        </Hideable>
      ) : null}
      {showMobile ? (
        <Hideable onHide={() => void updateSettings({ showMobileButton: false })}>
          <RailButton
            id="mobile"
            icon={Smartphone}
            label={translate('auto.components.sidebar.SidebarNav.1b5c41caee', 'Orca Lab Mobile')}
            active={activeView === 'mobile'}
            onClick={() => {
              mobileBadge.dismiss()
              openMobilePage()
            }}
            badge={<RailBadge count={mobileBadge.visible ? 'dot' : null} tone="neutral" />}
          />
        </Hideable>
      ) : null}
      <TeamSidebarRailMore />
      <div className="flex-1" />
      <SidebarSettingsHelpMenu />
    </nav>
  )
}
