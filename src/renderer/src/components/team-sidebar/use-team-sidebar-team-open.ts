import { useCallback } from 'react'
import {
  updateTeamSidebarTeamChoices,
  useTeamSidebarTeamChoicesStore
} from './team-sidebar-team-open-store'
import { teamSidebarTeamOpen, withTeamSidebarTeamOpen } from './team-sidebar-teams'

/**
 * Whether a team in the Team list shows its members, and the toggle that keeps the choice under `key`
 * on this device. `savedAs`: the project name an earlier choice for it was kept under, read when `key`
 * has none.
 */
export function useTeamSidebarTeamOpen(
  key: string,
  savedAs: string | null,
  openProject: boolean
): { open: boolean; toggle: () => void } {
  const choices = useTeamSidebarTeamChoicesStore()
  const open = teamSidebarTeamOpen(
    choices,
    savedAs === null || savedAs === key ? [key] : [key, savedAs],
    openProject
  )
  const toggle = useCallback(
    () => updateTeamSidebarTeamChoices((before) => withTeamSidebarTeamOpen(before, key, !open)),
    [key, open]
  )
  return { open, toggle }
}
