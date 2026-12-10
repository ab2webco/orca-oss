import React from 'react'
import { useAppStore } from '@/store'
import { getRepositoryGameActionsSectionId } from '@/components/settings/repository-settings-targets'
import { TeamActionDockConnected } from '@/components/team-panel/TeamActionDockConnected'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'

/** The project's orca.yaml buttons under the lead's header, where the Team tab's dock was (ORCA-1652). */
export function AgentHomeLeadActions({
  team
}: {
  team: TeamPanelGameModel
}): React.JSX.Element | null {
  const hasRepoSettings = useAppStore((s) => s.repos.some((repo) => repo.id === team.repoId))
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  return (
    <div data-agent-home-actions="" className="px-1 empty:hidden">
      <TeamActionDockConnected
        model={team}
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
