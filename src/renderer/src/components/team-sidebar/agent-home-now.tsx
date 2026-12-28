import React from 'react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { teamMemberCardLine } from '@/components/team-panel/team-card-line'
import { teamMemberStatusOf } from '@/components/team-panel/team-agent-status'
import { activeTeamMembersOf } from '@/components/team-panel/team-lead-facts'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { AgentHomeNote, AgentHomeSection } from './agent-home-parts'
import { AgentHomeNowRow } from './agent-home-now-row'
import { useMarkAgentHomeEmptyShown } from './agent-home-empty-shown'

/**
 * What a member is doing, in words: its state's line, else the first line of its latest report
 * when the state says no more than its status. Never a command or a tool name (ORCA-1652).
 */
export function teamNowDoingOf(card: TeamMemberCard): { text: string; asks: boolean } {
  const line = teamMemberCardLine(card)
  const plain = line.text === teamMemberStatusOf(card).label
  const report =
    card.summary
      ?.split('\n')
      .find((one) => one.trim())
      ?.trim() ?? null
  return { text: plain && report && !line.attention ? report : line.text, asks: line.attention }
}

/** Team now: one row per active member, what it is doing, its PR and CI, and since when (ORCA-1652). */
function AgentHomeNoMembers({
  leadKey,
  onStart
}: {
  leadKey: string
  onStart: () => void
}): React.JSX.Element {
  // Why: while this block is on screen the Team sidebar leaves its own start action out (ORCA-1783).
  useMarkAgentHomeEmptyShown(leadKey)
  return (
    <div
      data-agent-home-empty="members"
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <AgentHomeNote>{translate('teamPanel.tabs.team.emptyTitle', 'No agents yet')}</AgentHomeNote>
      <Button size="xs" variant="outline" onClick={onStart}>
        {translate('teamSidebar.add.fromTicket', 'Start from a ticket')}
      </Button>
    </div>
  )
}

export function AgentHomeNow({
  leadKey,
  members,
  now
}: {
  /** The lead whose Home this is: its empty block stands in for the sidebar's start action. */
  leadKey: string
  members: readonly TeamMemberCard[]
  now: number
}): React.JSX.Element {
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const active = activeTeamMembersOf(members)
  return (
    <AgentHomeSection id="now" title={translate('teamSidebar.agent.teamNow', 'Team now')}>
      {active.length === 0 && members.length > 0 ? (
        // Why no first-ticket offer: the team has members; they rest in the left Team view.
        <AgentHomeNote>
          {members.length === 1
            ? translate(
                'teamSidebar.agent.teamRestingOne',
                'No one is working now; 1 member is paused or waiting'
              )
            : translate(
                'teamSidebar.agent.teamResting',
                'No one is working now; {{count}} members are paused or waiting',
                { count: members.length }
              )}
        </AgentHomeNote>
      ) : active.length === 0 ? (
        <AgentHomeNoMembers leadKey={leadKey} onStart={() => openTaskPage()} />
      ) : (
        <div className="-mx-2 flex flex-col">
          {active.map((card) => (
            <AgentHomeNowRow
              key={card.paneKey}
              card={card}
              doing={teamNowDoingOf(card)}
              now={now}
            />
          ))}
        </div>
      )}
    </AgentHomeSection>
  )
}
