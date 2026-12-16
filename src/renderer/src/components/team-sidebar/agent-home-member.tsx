import { teamStewardMarkText } from '@/components/team-panel/team-steward-text'
import React from 'react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useNow } from '@/components/dashboard/useNow'
import {
  teamAgeText,
  teamHelpersCountText,
  teamModelText,
  teamPhaseText
} from '@/components/team-panel/team-card-text'
import { TeamMemberCardDetail } from '@/components/team-panel/TeamMemberCardDetail'
import { teamMemberCardLine } from '@/components/team-panel/team-card-line'
import { teamMemberStatusOf } from '@/components/team-panel/team-agent-status'
import { teamHostWorktreeMissing } from '@/components/team-panel/team-session-host-worktree'
import { TeamMemberMoveAction } from '@/components/team-panel/TeamMemberMoveAction'
import { TeamMemberCancelLaunchAction } from '@/components/team-panel/TeamMemberCancelLaunchAction'
import { TeamMemberSteer } from '@/components/team-panel/TeamMemberSteer'
import { TeamSubagentRows, useTeamHelpers } from '@/components/team-panel/TeamSubagentRows'
import { gameMoveTicketOf } from '../../../../shared/orchestrator-game-move-prompt'
import type { TeamLeadCard, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { AgentHomeHeader, AgentHomeNote, AgentHomeSection } from './agent-home-parts'
import { AgentHomeBreadcrumb } from './agent-home-nav'
import { MemberHomeMessages } from './agent-home-messages'
import { TeamSidebarMemberActions } from './TeamSidebarMemberActions'
import { openLeadTab } from './team-sidebar-lead-home'

/** A member's Home: the way back to its lead, who it is, its work and PR, its project. */
export function MemberHome({
  lead,
  member,
  project
}: {
  lead: TeamLeadCard
  member: TeamMemberCard
  project: { repoId: string; name: string } | null
}): React.JSX.Element {
  const now = useNow(30_000)
  const line = teamMemberCardLine(member)
  // Why no button for a permission: the header's terminal icon is where it is answered, the one
  // place that opens the terminal (ORCA-1652); a question waits in the lead's Needs you.
  const answer =
    member.needsYou && member.ask && member.ask.kind !== 'permission' ? (
      <Button size="xs" onClick={() => openLeadTab(lead, 'agent-inbox')}>
        {translate('teamSidebar.agent.answerInInbox', 'Answer in Inbox')}
      </Button>
    ) : null
  // Why: a member with no ticket, branch, PR or report would show a bare heading; its terminal is what is left to see.
  const workEmpty =
    !member.ticket?.title && !member.pr && !member.branch && !member.summary && answer === null
  const moveTicket = gameMoveTicketOf(member)
  // Why one action: the card offered the answer first, then Move for a stopped ticket, then Cancel for a queued launch.
  const action =
    answer ??
    (moveTicket ? (
      <TeamMemberMoveAction name={member.name} ticket={moveTicket} />
    ) : member.condition === 'queued' ? (
      <TeamMemberCancelLaunchAction card={member} />
    ) : null)
  const { running } = useTeamHelpers(member)
  const hostWorktreeMissing = useAppStore((state) =>
    teamHostWorktreeMissing(member, state.getKnownWorktreeById)
  )
  return (
    <>
      <AgentHomeBreadcrumb lead={lead} name={member.name} />
      <AgentHomeHeader
        role="member"
        facts={member}
        tone={teamMemberStatusOf(member).tone}
        characterKey={member.characterKey}
        title={member.name}
        ticket={member.ticket?.identifier ?? null}
        line={line.text}
        lineAsks={line.attention}
        repoId={project?.repoId ?? null}
        model={teamModelText(member.model)}
        // Why only with no Work detail: its steward fold is that move's one place (ORCA-1758).
        steward={workEmpty ? teamStewardMarkText(member.steward, now) : null}
        meta={[
          member.flowPhase ? teamPhaseText(member.flowPhase, member.pr?.state) : null,
          member.since !== null ? teamAgeText(member.since, now) : null,
          member.inFolder
            ? translate('teamPanel.card.inFolder', 'In the folder, no worktree')
            : null
        ]}
        actions={
          <TeamSidebarMemberActions
            card={member}
            offline={member.host.kind === 'remote' && !member.host.reachable}
          />
        }
      />
      <AgentHomeSection
        id="work"
        title={translate('teamSidebar.agent.work', 'Work')}
        aside={
          running > 0 ? (
            <span data-team-helpers="" className="tabular-nums">
              {teamHelpersCountText(running)}
            </span>
          ) : null
        }
      >
        <div className="-mx-3 empty:hidden">
          <TeamSubagentRows card={member} now={now} inset="status" />
        </div>
        {workEmpty ? (
          <div
            data-agent-home-empty="work"
            className="flex flex-wrap items-center justify-between gap-2"
          >
            {/* Why no terminal button here: the header's terminal icon is its one place (ORCA-1652). */}
            <AgentHomeNote>
              {translate('teamSidebar.agent.workEmpty', 'No report or PR yet')}
            </AgentHomeNote>
            {action ? <div className="w-full empty:hidden">{action}</div> : null}
          </div>
        ) : (
          <div className="-mx-3">
            <TeamMemberCardDetail
              card={member}
              now={now}
              answer={action}
              hostWorktreeMissing={hostWorktreeMissing}
            />
          </div>
        )}
        <TeamMemberSteer card={member} />
        {member.summary ? (
          <div data-agent-home-report="" className="flex flex-col gap-0.5 pb-1">
            <span className="text-[11px] text-muted-foreground">
              {translate('teamSidebar.agent.latestReport', 'Latest report')}
            </span>
            <p className="line-clamp-6 whitespace-pre-line break-words text-xs text-foreground">
              {member.summary}
            </p>
          </div>
        ) : null}
      </AgentHomeSection>
      <MemberHomeMessages lead={lead} ticket={member.ticket?.identifier ?? null} />
    </>
  )
}
