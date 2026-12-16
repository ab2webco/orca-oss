import { useEffect } from 'react'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { useTeamSidebarStore } from './team-sidebar-store'
import { useLeadStartPending } from '@/components/team-panel/lead-start-pending'

// Why once per window: after that, a person's own choice in the right sidebar stands.
let restored = false

/**
 * The window's first Team view, with nothing selected yet, selects the open project's lead the way
 * a click does: its row reads as the current one, so the right sidebar opens its Home, never Files
 * until a second click (owner, ORCA-1652).
 */
export function useRestoreTeamSelection(lead: Pick<TeamLeadCard, 'paneKey' | 'worktreeId'>): void {
  const { paneKey, worktreeId } = lead
  // Why: a lead that reads live ends its start, so a later loss never reads as a failed start.
  useEffect(() => {
    if (paneKey && worktreeId) {
      useLeadStartPending.getState().clear(worktreeId)
    }
  }, [paneKey, worktreeId])
  useEffect(() => {
    if (restored || !paneKey) {
      return
    }
    restored = true
    // Why not over All teams: the person opened it, and a restored lead would close it under them.
    const { selection, overview } = useTeamSidebarStore.getState()
    if (selection === null && !overview) {
      selectTeamSidebarRow({ kind: 'lead', paneKey, worktreeId })
    }
  }, [paneKey, worktreeId])
}
