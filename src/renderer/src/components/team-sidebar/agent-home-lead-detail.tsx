import React from 'react'
import { TeamSubagentRows } from '@/components/team-panel/TeamSubagentRows'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'

/** The lead's own subagents, right under its header (ORCA-1652); the steward is a face in it (ORCA-1692). */
export function AgentHomeLeadDetail({
  lead,
  now
}: {
  lead: Pick<TeamLeadCard, 'paneKey' | 'subagents'>
  now: number
}): React.JSX.Element {
  return (
    <div data-agent-home-lead-helpers="" className="empty:hidden">
      <TeamSubagentRows card={lead} now={now} inset="status" />
    </div>
  )
}
