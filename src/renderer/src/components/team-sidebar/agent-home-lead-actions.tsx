import React from 'react'
import { useAppStore } from '@/store'
import { getRepositoryGameActionsSectionId } from '@/components/settings/repository-settings-targets'
import { TeamActionDockConnected } from '@/components/team-panel/TeamActionDockConnected'
import type { TeamLeadMenuItem } from '@/components/team-panel/TeamActionMenu'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'

/**
 * The project's orca.yaml actions in the lead header's menu, and under the header only a run's
 * confirmation, progress and reply; the dock's row of buttons over the Home is gone (ORCA-1652).
 */
export function AgentHomeLeadActions({
  team,
  menuSlot,
  leadItems
}: {
  team: TeamPanelGameModel
  menuSlot: HTMLElement | null
  /** The lead's own menu entries: Resume launches under a STOP, Name your lead. */
  leadItems: readonly TeamLeadMenuItem[]
}): React.JSX.Element | null {
  const hasRepoSettings = useAppStore((s) => s.repos.some((repo) => repo.id === team.repoId))
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  return (
    <div data-agent-home-actions="" className="empty:hidden">
      <TeamActionDockConnected
        model={team}
        menuSlot={menuSlot}
        leadItems={leadItems}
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
