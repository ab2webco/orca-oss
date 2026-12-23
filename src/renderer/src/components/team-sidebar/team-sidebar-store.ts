import { create } from 'zustand'
import type { TeamSidebarSelection } from './team-sidebar-model'

export type TeamSidebarView = 'team' | 'workspaces' | 'machines'

type TeamSidebarState = {
  /** The left-panel body the person picked on the rail; null until they pick one. */
  view: TeamSidebarView | null
  selection: TeamSidebarSelection | null
  /** All teams is open in the right sidebar's Home, in place of one agent's Home (ORCA-1783). */
  overview: boolean
  /** The workspace active right after the selection; once another opens, the agent view lets go. */
  anchorWorktreeId: string | null
  setView: (view: TeamSidebarView) => void
  select: (selection: TeamSidebarSelection | null) => void
  showOverview: (overview: boolean) => void
  anchor: (worktreeId: string | null) => void
}

// Why a module store: the rail, the body and the Team panel's focused card all read one selection.
export const useTeamSidebarStore = create<TeamSidebarState>((set) => ({
  view: null,
  selection: null,
  overview: false,
  anchorWorktreeId: null,
  setView: (view) => set({ view }),
  // Why close All teams: selecting one agent or project opens its own Home in the same place.
  select: (selection) => set({ selection, overview: false }),
  showOverview: (overview) => set({ overview }),
  anchor: (anchorWorktreeId) => set({ anchorWorktreeId })
}))

/**
 * The one list unless Machines is picked: 'team' stays a name for that list, so a saved choice, a
 * shortcut or a question's jump still lands on the team inside it (ORCA-1783).
 */
export function resolveTeamSidebarView(chosen: TeamSidebarView | null): 'workspaces' | 'machines' {
  return chosen === 'machines' ? 'machines' : 'workspaces'
}

export function useTeamSidebarView(): 'workspaces' | 'machines' {
  return resolveTeamSidebarView(useTeamSidebarStore((s) => s.view))
}

/** The member card the right sidebar's Team panel opens expanded; null with no member selected. */
export function useTeamSidebarFocusedPaneKey(): string | null {
  return useTeamSidebarStore((s) => (s.selection?.kind === 'member' ? s.selection.paneKey : null))
}
