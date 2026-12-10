import { useAppStore } from '@/store'
import { TEAM_HOSTS_SECTION_ID } from './TeamHostsSection'

/** Opens Settings on the team's hosts, with their gauges and summary (ORCA-1652). */
export function openTeamHostsSettings(): void {
  const state = useAppStore.getState()
  state.openSettingsTarget({
    pane: 'orchestration',
    repoId: null,
    sectionId: TEAM_HOSTS_SECTION_ID
  })
  state.openSettingsPage()
}
