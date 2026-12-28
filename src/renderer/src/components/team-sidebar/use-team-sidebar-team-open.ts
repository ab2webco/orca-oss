import { useCallback } from 'react'
import {
  updateTeamSidebarProjectPrefs,
  useTeamSidebarProjectPrefs
} from './team-sidebar-project-prefs-store'
import { teamSidebarTeamOpen, withTeamSidebarTeamOpen } from './team-sidebar-teams'

/**
 * Whether a team in the Team list shows its members, and the toggle that saves the choice under `key`.
 * `savedAs`: the project name an earlier choice for it was kept under, read when `key` has none.
 */
export function useTeamSidebarTeamOpen(
  key: string,
  savedAs: string | null,
  openProject: boolean
): { open: boolean; toggle: () => void } {
  const prefs = useTeamSidebarProjectPrefs()
  const open = teamSidebarTeamOpen(
    prefs,
    savedAs === null || savedAs === key ? [key] : [key, savedAs],
    openProject
  )
  const toggle = useCallback(
    () => updateTeamSidebarProjectPrefs((before) => withTeamSidebarTeamOpen(before, key, !open)),
    [key, open]
  )
  return { open, toggle }
}
