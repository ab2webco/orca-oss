import { useMemo } from 'react'
import { teamLeadFactsOf, type TeamLeadFacts } from '@/components/team-panel/team-lead-facts'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { useTeamInboxRead } from './team-inbox-parts'

/** The lead Home's facts, read once for the Display and Home alike (ORCA-1758). */
export function useTeamLeadFacts(team: TeamPanelGameModel): TeamLeadFacts {
  const { needsCount } = useTeamInboxRead(team)
  return useMemo(() => teamLeadFactsOf(team, needsCount), [team, needsCount])
}
