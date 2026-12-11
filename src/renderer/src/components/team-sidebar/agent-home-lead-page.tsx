import React from 'react'
import { translate } from '@/i18n/i18n'
import { useNow } from '@/components/dashboard/useNow'
import { teamHelpersCountText, teamModelText } from '@/components/team-panel/team-card-text'
import { teamLeadStatusOf } from '@/components/team-panel/team-agent-status'
import { TeamOpenTerminalButton } from '@/components/team-panel/TeamOpenTerminalButton'
import { TeamStewardSteps } from '@/components/team-panel/TeamStewardSteps'
import { TeamSubagentRows, useTeamHelpers } from '@/components/team-panel/TeamSubagentRows'
import type { TeamLeadCard, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { AgentHomeHeader, AgentHomeNote, AgentHomeSection } from './agent-home-parts'
import { AgentHomeBreadcrumb } from './agent-home-nav'
import { leadHomeStatusOf } from './agent-home-lead-status'

/**
 * The lead's own page, as a member's: who it is, its helpers and the steward's whole log with when
 * a change applies; the Home keeps only what the team needs now (owner, ORCA-1652).
 */
export function LeadPage({
  team,
  lead,
  project,
  onBack
}: {
  team: TeamPanelGameModel
  lead: TeamLeadCard
  project: { repoId: string; name: string } | null
  onBack: () => void
}): React.JSX.Element {
  const now = useNow(30_000)
  const status = leadHomeStatusOf(lead, team.stopped, lead.name)
  const { running } = useTeamHelpers(lead)
  return (
    <div data-agent-home-lead-page="" className="flex flex-col">
      <AgentHomeBreadcrumb
        lead={lead}
        name={lead.name}
        crumb={translate('teamSidebar.agent.teamCrumb', 'Team')}
        onBack={onBack}
      />
      <AgentHomeHeader
        role="lead"
        facts={lead}
        tone={teamLeadStatusOf(lead).tone}
        characterKey={lead.characterKey}
        title={lead.name}
        line={status.text}
        lineAsks={status.asks}
        repoId={project?.repoId ?? null}
        project={project?.name ?? null}
        model={teamModelText(lead.model)}
        meta={[lead.account?.email ?? null]}
        actions={<TeamOpenTerminalButton session={lead} name={lead.name} />}
      />
      <AgentHomeSection
        id="helpers"
        title={translate('teamSidebar.agent.helpers', 'Helpers')}
        aside={
          running > 0 ? <span className="tabular-nums">{teamHelpersCountText(running)}</span> : null
        }
      >
        <div className="-mx-3 empty:hidden">
          <TeamSubagentRows card={lead} now={now} inset="status" />
        </div>
        {(lead.subagents?.length ?? 0) === 0 ? (
          <AgentHomeNote>
            {translate('teamSidebar.agent.noHelpers', 'No helpers running')}
          </AgentHomeNote>
        ) : null}
      </AgentHomeSection>
      <AgentHomeSection id="steward" title={translate('teamPanel.card.detail.steward', 'Steward')}>
        {lead.steward ? (
          <div className="text-xs">
            <TeamStewardSteps row={lead.steward} />
          </div>
        ) : (
          <AgentHomeNote>
            {translate('teamSidebar.agent.noSteward', 'The steward has not changed the model yet')}
          </AgentHomeNote>
        )}
      </AgentHomeSection>
    </div>
  )
}
