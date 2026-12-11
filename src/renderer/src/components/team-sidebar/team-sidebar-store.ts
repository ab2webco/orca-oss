import { create } from 'zustand'
import { useHasGameLeadHandle } from '@/components/team-panel/game-lead-handles'
import type { TeamSidebarSelection } from './team-sidebar-model'

export type TeamSidebarView = 'team' | 'workspaces' | 'machines'

type TeamSidebarState = {
  /** The left-panel body the person picked on the rail; null until they pick one. */
  view: TeamSidebarView | null
  selection: TeamSidebarSelection | null
  /** The workspace active right after the selection; once another opens, the agent view lets go. */
  anchorWorktreeId: string | null
  setView: (view: TeamSidebarView) => void
  select: (selection: TeamSidebarSelection | null) => void
  anchor: (worktreeId: string | null) => void
}

// Why a module store: the rail, the body and the Team panel's focused card all read one selection.
export const useTeamSidebarStore = create<TeamSidebarState>((set) => ({
  view: null,
  selection: null,
  anchorWorktreeId: null,
  setView: (view) => set({ view }),
  select: (selection) => set({ selection }),
  anchor: (anchorWorktreeId) => set({ anchorWorktreeId })
}))

/** Team while a lead runs, else Workspaces, until the person picks a view on the rail. */
export function resolveTeamSidebarView(
  chosen: TeamSidebarView | null,
  hasLead: boolean
): TeamSidebarView {
  return chosen ?? (hasLead ? 'team' : 'workspaces')
}

export function useTeamSidebarView(): TeamSidebarView {
  const chosen = useTeamSidebarStore((s) => s.view)
  const hasLead = useHasGameLeadHandle()
  return resolveTeamSidebarView(chosen, hasLead)
}

/** The member card the right sidebar's Team panel opens expanded; null with no member selected. */
export function useTeamSidebarFocusedPaneKey(): string | null {
  return useTeamSidebarStore((s) => (s.selection?.kind === 'member' ? s.selection.paneKey : null))
}
