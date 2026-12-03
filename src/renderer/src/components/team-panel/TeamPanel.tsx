import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { openGamePanelSettings } from '@/components/settings/game-panel-settings-link'
import { getRepositoryGameActionsSectionId } from '@/components/settings/repository-settings-targets'
import { useAppStore } from '@/store'
import { useActiveWorktree } from '@/store/selectors'
import { TeamActionDockConnected } from './TeamActionDockConnected'
import { TeamPanelView } from './TeamPanelView'
import { teamPanelModelWithSettings } from './team-panel-model-settings'
import { useTeamPanelModel } from './use-team-panel-model'
import { useTeamPanelSettings } from './use-team-panel-look'

export default function TeamPanel(): React.JSX.Element {
  // Why: the right sidebar is memoized, so its copy follows a language switch only through this.
  useTranslation()
  const read = useTeamPanelModel()
  const panel = useTeamPanelSettings()
  const pluginsOn = useAppStore((s) => s.settings?.pluginSystemEnabled === true)
  const source = useMemo(
    () =>
      read.section.kind === 'ready'
        ? {
            ...read,
            section: {
              kind: 'ready' as const,
              value: teamPanelModelWithSettings(read.section.value, { ...panel, pluginsOn })
            }
          }
        : read,
    [read, panel, pluginsOn]
  )
  const activeRepoId = useActiveWorktree()?.repoId ?? null
  const repos = useAppStore((s) => s.repos)
  const hasRepoSettings = useCallback(
    (repoId: string) => repos.some((repo) => repo.id === repoId),
    [repos]
  )
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const openSettings = (repoId: string | null): void =>
    openGamePanelSettings({ openSettingsTarget, openSettingsPage }, repoId)
  return (
    <TeamPanelView
      source={source}
      look={panel.look}
      activeRepoId={activeRepoId}
      hasRepoSettings={hasRepoSettings}
      onOpenSettings={openSettings}
      dock={(model) => (
        <TeamActionDockConnected
          model={model}
          // Why null: a folder workspace's group has no settings pane to open (ORCA-1348).
          onOpenActions={
            hasRepoSettings(model.repoId)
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
      )}
    />
  )
}
