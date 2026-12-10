import React from 'react'
import { Settings2 } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { openGamePanelSettings } from '@/components/settings/game-panel-settings-link'

/** With no lead, the Team view's gear opens the active workspace's project game section (ORCA-1328). */
export function TeamSidebarProjectSettings(): React.JSX.Element {
  const repoId = useAppStore((s) => {
    const id = s.activeWorktreeId
    const found = id
      ? Object.values(s.worktreesByRepo)
          .flat()
          .find((worktree) => worktree.id === id)
      : undefined
    return found && s.repos.some((repo) => repo.id === found.repoId) ? found.repoId : null
  })
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const label = repoId
    ? translate('teamPanel.header.projectSettings', 'Project settings')
    : translate('teamPanel.header.panelSettings', 'Panel settings')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          data-team-sidebar-project-settings=""
          aria-label={label}
          className="text-muted-foreground"
          onClick={() => openGamePanelSettings({ openSettingsTarget, openSettingsPage }, repoId)}
        >
          <Settings2 className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  )
}
