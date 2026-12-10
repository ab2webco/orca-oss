import React from 'react'
import { CalendarClock } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { getRepositoryGameActionsSectionId } from '@/components/settings/repository-settings-targets'
import { TeamActionDockConnected } from '@/components/team-panel/TeamActionDockConnected'
import { TEAM_ACTION_MENU_ROW } from '@/components/team-panel/TeamActionMenu'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'

/**
 * The project's orca.yaml actions in the lead header's menu, and under the header only a run's
 * confirmation, progress and reply; the dock's row of buttons over the Home is gone (ORCA-1652).
 */
export function AgentHomeLeadActions({
  team,
  menuSlot
}: {
  team: TeamPanelGameModel
  menuSlot: HTMLElement | null
}): React.JSX.Element | null {
  const hasRepoSettings = useAppStore((s) => s.repos.some((repo) => repo.id === team.repoId))
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const openAutomationsPage = useAppStore((s) => s.openAutomationsPage)
  return (
    <div data-agent-home-actions="" className="empty:hidden">
      <TeamActionDockConnected
        model={team}
        menuSlot={menuSlot}
        menuFooter={
          <button
            type="button"
            role="menuitem"
            data-agent-home-automations=""
            className={`${TEAM_ACTION_MENU_ROW} text-muted-foreground`}
            onClick={openAutomationsPage}
          >
            <CalendarClock className="size-3.5" aria-hidden />
            <span className="min-w-0 truncate">
              {translate('teamSidebar.agent.automationsOpen', 'Automations')}
            </span>
          </button>
        }
        // Why null: a folder workspace's group has no settings pane to open (ORCA-1348).
        onOpenActions={
          hasRepoSettings
            ? (repoId) => {
                openSettingsTarget({
                  pane: 'repo',
                  repoId,
                  sectionId: getRepositoryGameActionsSectionId(repoId)
                })
                openSettingsPage()
              }
            : null
        }
      />
    </div>
  )
}
