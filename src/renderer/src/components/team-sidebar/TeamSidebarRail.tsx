import React from 'react'
import { useShortcutKeyComboDetails } from '@/hooks/useShortcutLabel'
import { translate } from '@/i18n/i18n'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { useActivityUnreadCount } from '@/components/activity/useActivityUnreadCount'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { useHasGameLeadHandle } from '@/components/team-panel/game-lead-handles'
import { HideSidebarMenu } from '@/components/sidebar/sidebar-nav-controls'
import { useMobileSidebarOnboardingBadge } from '@/components/sidebar/mobile-sidebar-onboarding-badge'
import { SidebarSettingsHelpMenu } from '@/components/sidebar/SidebarSettingsHelpMenu'
import { TEAM_SIDEBAR_RAIL_WIDTH_PX } from './team-sidebar-rail-width'
import { TeamSidebarRailMore } from './TeamSidebarRailMore'
import { TeamSidebarRailTasks } from './TeamSidebarRailTasks'
import { RailBadge, RailButton } from './team-sidebar-rail-button'
import { useTeamSidebarQuestions } from './use-team-sidebar-questions'
import { useTeamSidebarRailEntries } from './use-team-sidebar-rail-entries'
import { useOtherProjectQuestions } from './use-other-project-questions'
import { useOpenGameOwnerQuestionCount } from '@/components/game-inbox/use-other-game-inbox-groups'

/** The open owner questions on the Workspaces icon, this project's and every other's; mounted only while a lead runs, so no read starts without one. */
function TeamNeedsYouBadge(): React.JSX.Element | null {
  const { section } = useTeamPanelModel({ background: true })
  const team = section.kind === 'ready' && section.value.kind === 'team' ? section.value : null
  const leadWorktreeId = team?.lead.worktreeId ?? null
  const { questions } = useTeamSidebarQuestions(leadWorktreeId)
  const others = useOtherProjectQuestions(leadWorktreeId).length
  return <RailBadge count={questions.length + others} tone="attention" />
}

/** With no lead here, the questions other projects' leads ask, read from the window's shared list (ORCA-1783). */
function OtherProjectsNeedYouBadge(): React.JSX.Element | null {
  return <RailBadge count={useOpenGameOwnerQuestionCount()} tone="attention" />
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

/** The slim icon rail left of the sidebar panel: the entries the person pinned, then More, which always stays (ORCA-1652). */
export function TeamSidebarRail(): React.JSX.Element {
  const hasLead = useHasGameLeadHandle()
  const { entries, setPinned } = useTeamSidebarRailEntries()
  const shown = new Map(entries.filter((entry) => entry.pinned).map((entry) => [entry.id, entry]))
  const activityUnread = useActivityUnreadCount(shown.has('activity'), 'sidebar-badge')
  const mobileBadge = useMobileSidebarOnboardingBadge(shown.has('mobile'))
  const [workspacesShortcut] = useShortcutKeyComboDetails('team.showWorkspaces')
  const shortcutOf: Record<string, ReturnType<typeof useShortcutKeyComboDetails>[number]> = {
    workspaces: workspacesShortcut
  }
  const badgeOf = (id: string): React.ReactNode => {
    // Why on Workspaces: the one list holds every team, so what needs you counts there (ORCA-1783).
    if (id === 'workspaces') {
      return hasLead ? <TeamNeedsYouBadge /> : <OtherProjectsNeedYouBadge />
    }
    if (id === 'activity') {
      return <RailBadge count={activityUnread} tone="neutral" />
    }
    if (id === 'mobile') {
      return <RailBadge count={mobileBadge.visible ? 'dot' : null} tone="neutral" />
    }
    const pluginCount = shown.get(id)?.badgeCount
    return pluginCount ? <RailBadge count={pluginCount} tone="neutral" /> : null
  }

  return (
    <nav
      data-team-sidebar-rail=""
      aria-label={translate('teamSidebar.rail.label', 'Navigation')}
      style={{ width: TEAM_SIDEBAR_RAIL_WIDTH_PX }}
      className="flex shrink-0 flex-col items-center gap-3 border-r border-worktree-sidebar-border bg-worktree-sidebar py-2.5"
    >
      {[...shown.values()].map((entry) => {
        if (entry.id === 'tasks') {
          return <TeamSidebarRailTasks key={entry.id} />
        }
        return (
          <Hideable key={entry.id} onHide={() => setPinned(entry.id, false)}>
            <RailButton
              id={entry.id}
              icon={entry.icon}
              label={entry.label}
              // Why the count in the name: the old nav row read "Agents 3" to a screen reader.
              aria-label={
                entry.id === 'activity' && activityUnread > 0
                  ? `${entry.label} ${activityUnread}`
                  : undefined
              }
              active={entry.active}
              shortcut={shortcutOf[entry.id]}
              onClick={() => {
                if (entry.id === 'mobile') {
                  mobileBadge.dismiss()
                }
                entry.open()
              }}
              badge={badgeOf(entry.id)}
            />
          </Hideable>
        )
      })}
      <TeamSidebarRailMore />
      <div className="flex-1" />
      <SidebarSettingsHelpMenu />
    </nav>
  )
}
