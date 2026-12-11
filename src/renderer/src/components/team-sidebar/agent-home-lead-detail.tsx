import React from 'react'
import { translate } from '@/i18n/i18n'
import { TeamSubagentRows } from '@/components/team-panel/TeamSubagentRows'
import { TeamFactsGrid } from '@/components/team-panel/TeamMemberCardDetail'
import { TeamStewardSteps } from '@/components/team-panel/TeamStewardSteps'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'

/** The lead's own subagents and the steward's model steps, right under its header (ORCA-1652). */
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
        // Why only the steward: host, model and branch already read in the header's facts line.
        <div data-agent-home-lead-detail="" className="@container px-3 pb-2 text-xs">
          <TeamFactsGrid
            facts={[
              {
                key: 'steward',
                label: translate('teamPanel.card.detail.steward', 'Steward'),
                value: <TeamStewardSteps row={lead.steward} />,
                wraps: true
              }
            ]}
          />
        </div>
      ) : null}
    </>
  )
}
