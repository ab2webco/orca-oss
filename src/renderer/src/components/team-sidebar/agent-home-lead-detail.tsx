import React from 'react'
import { TeamSubagentRows } from '@/components/team-panel/TeamSubagentRows'
import { TeamStewardFold } from '@/components/team-panel/TeamStewardFold'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'

/** The lead's own subagents and the steward folded to one line, right under its header (ORCA-1652). */
export function AgentHomeLeadDetail({
  lead,
  now
}: {
  lead: Pick<TeamLeadCard, 'paneKey' | 'subagents' | 'steward'>
  now: number
}): React.JSX.Element {
  return (
    <>
      <div data-agent-home-lead-helpers="" className="empty:hidden">
        <TeamSubagentRows card={lead} now={now} inset="status" />
      </div>
      {lead.steward ? (
        // Why folded: the Home shows what things are; the log is one click away (owner, ORCA-1652).
        <div data-agent-home-lead-detail="">
          <TeamStewardFold row={lead.steward} foldKey={`lead:${lead.paneKey}`} now={now} />
        </div>
      ) : null}
    </>
  )
}
