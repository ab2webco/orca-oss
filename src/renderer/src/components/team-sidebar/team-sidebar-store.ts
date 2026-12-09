import { create } from 'zustand'
import type { TeamSidebarSelection } from './team-sidebar-model'

export type TeamSidebarView = 'team' | 'workspaces'

type TeamSidebarState = {
  /** The rail's choice of left-sidebar body: the Team view or today's workspace list. */
  view: TeamSidebarView
  selection: TeamSidebarSelection | null
  setView: (view: TeamSidebarView) => void
  select: (selection: TeamSidebarSelection | null) => void
}

// Why a module store: the rail, the body and the Team panel's focused card all read one selection.
export const useTeamSidebarStore = create<TeamSidebarState>((set) => ({
  view: 'team',
  selection: null,
  setView: (view) => set({ view }),
  select: (selection) => set({ selection })
}))

/** The member card the right sidebar's Team panel opens expanded; null with no member selected. */
export function useTeamSidebarFocusedPaneKey(): string | null {
  return useTeamSidebarStore((s) => (s.selection?.kind === 'member' ? s.selection.paneKey : null))
}
