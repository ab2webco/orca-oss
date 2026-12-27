import { useCallback } from 'react'
import {
  updateTeamSidebarProjectPrefs,
  useTeamSidebarProjectPrefs
} from './team-sidebar-project-prefs-store'
import { teamSidebarTeamOpen, withTeamSidebarTeamOpen } from './team-sidebar-teams'

/** Whether a team in the Team list shows its members, and the toggle that saves the choice. */
export function useTeamSidebarTeamOpen(
  name: string,
  openProject: boolean
): { open: boolean; toggle: () => void } {
  const prefs = useTeamSidebarProjectPrefs()
  const open = teamSidebarTeamOpen(prefs, name, openProject)
  const toggle = useCallback(
    () => updateTeamSidebarProjectPrefs((before) => withTeamSidebarTeamOpen(before, name, !open)),
    [name, open]
  )
  return { open, toggle }
}
