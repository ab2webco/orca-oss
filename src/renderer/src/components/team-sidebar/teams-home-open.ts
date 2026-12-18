import { useAppStore } from '@/store'
import { useTeamSidebarStore } from './team-sidebar-store'

/** Opens All teams in the right sidebar's Home: every team and every question, on any host (ORCA-1783). */
export function openTeamsOverview(): void {
  useTeamSidebarStore.getState().showOverview(true)
  const state = useAppStore.getState()
  state.setRightSidebarTab('agent')
  state.setRightSidebarOpen(true)
}

export function closeTeamsOverview(): void {
  useTeamSidebarStore.getState().showOverview(false)
}
