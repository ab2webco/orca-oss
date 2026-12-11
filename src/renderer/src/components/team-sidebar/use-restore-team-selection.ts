import { useEffect } from 'react'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { useTeamSidebarStore } from './team-sidebar-store'

// Why once per window: after that, a person's own choice in the right sidebar stands.
let restored = false

/**
 * The window's first Team view, with nothing selected yet, selects the open project's lead the way
 * a click does: its row reads as the current one, so the right sidebar opens its Home, never Files
 * until a second click (owner, ORCA-1652).
 */
export function useRestoreTeamSelection(lead: Pick<TeamLeadCard, 'paneKey' | 'worktreeId'>): void {
  const { paneKey, worktreeId } = lead
  useEffect(() => {
    if (restored || !paneKey) {
      return
    }
    restored = true
    if (useTeamSidebarStore.getState().selection === null) {
      selectTeamSidebarRow({ kind: 'lead', paneKey, worktreeId })
    }
  }, [paneKey, worktreeId])
}
