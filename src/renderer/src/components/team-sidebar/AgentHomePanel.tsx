import React, { useMemo } from 'react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useNow } from '@/components/dashboard/useNow'
import { useLocalHostName } from '@/lib/use-local-host-name'
import { useTeamPanelLook } from '@/components/team-panel/use-team-panel-look'
import { leadFactsOf } from '@/components/team-panel/TeamLeadCardRow'
import { MetaLine } from '@/components/team-panel/TeamMemberCardRow'
import { teamAgeText, teamModelText, teamPhaseText } from '@/components/team-panel/team-card-text'
import { TeamFactsGrid, TeamMemberCardDetail } from '@/components/team-panel/TeamMemberCardDetail'
import { TeamOpenTerminalButton } from '@/components/team-panel/TeamOpenTerminalButton'
import { TeamLeadRetireAction } from '@/components/team-panel/TeamLeadRetireAction'
import { teamLeadCardLine, teamMemberCardLine } from '@/components/team-panel/team-card-line'
import { openTeamSession } from '@/components/team-panel/team-session-open'
import { useTeamPanelTabStore } from '@/components/team-panel/team-panel-tab-store'
import {
  TeamPanelQueueSection,
  teamQueueEntriesOf
} from '@/components/team-panel/team-panel-queue-section'
import { TeamPanelScene } from '@/components/team-scene/TeamPanelScene'
import { useTeamScenePainter } from '@/components/team-scene/use-team-scene-painter'
import { TeamScenePainterContext } from '@/components/team-scene/team-scene-painter-context'
import type { GamePanelStyle } from '../../../../shared/orchestrator-game-panel'
import {
  useTeamSceneDiorama,
  useTeamSceneStyle
} from '@/components/team-scene/use-team-scene-style'
import { SidebarTeamAgentRow } from '@/components/sidebar/SidebarTeamAgentRow'
import { sidebarTeamRowActivity } from '@/components/sidebar/sidebar-team-row-lines'
import type {
  TeamLeadCard,
  TeamMemberCard,
  TeamPanelGameModel
} from '../../../../shared/team-panel-model-types'
import { AgentHomeHeader, AgentHomeNote, AgentHomeSection } from './agent-home-parts'
import { teamSidebarHostGroups } from './team-sidebar-model'
import { TeamSidebarNeedsYou, ROW_BUTTON } from './team-sidebar-sections'
import { TeamSidebarMemberActions } from './TeamSidebarMemberActions'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { useTeamSidebarQuestions } from './use-team-sidebar-questions'
import { useTeamSidebarAgentCard } from './use-team-sidebar-agent-card'
import { AgentProjectSection } from './agent-home-project-section'
import { agentHomeFacts } from './team-sidebar-agent-view'

function LeadHome({
  team,
  lead,
  project
}: {
  team: TeamPanelGameModel
  lead: TeamLeadCard
  project: { repoId: string; name: string } | null
}): React.JSX.Element {
  const now = useNow(30_000)
  const look = useTeamPanelLook()
  const localHostName = useLocalHostName()
  const { questions, answer } = useTeamSidebarQuestions(lead.worktreeId)
  const groups = useMemo(
    () => teamSidebarHostGroups(team.members, localHostName),
    [team.members, localHostName]
  )
  const line = teamLeadCardLine(lead)
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  return (
    <>
      <AgentHomeHeader
        role="lead"
        facts={lead}
        characterKey={lead.characterKey}
        title={lead.name}
        line={line.text}
        lineAsks={line.attention}
        repoId={project?.repoId ?? null}
        actions={
          <>
            <TeamOpenTerminalButton session={lead} name={lead.name} />
            <TeamLeadRetireAction lead={lead} />
          </>
        }
      />
      <div data-agent-home-facts="" className="px-3 text-xs">
        <TeamFactsGrid facts={agentHomeFacts(leadFactsOf(lead))} />
      </div>
      <div className="pt-1">
        <TeamSidebarNeedsYou questions={questions} onAnswer={answer} />
      </div>
      <AgentHomeSection
        id="members"
        title={translate('teamSidebar.agent.members', 'Members')}
        aside={<span className="tabular-nums">{team.members.length}</span>}
      >
        {team.members.length === 0 ? (
          <div data-agent-home-empty="members" className="flex items-center justify-between gap-2">
            <AgentHomeNote>
              {translate('teamPanel.tabs.team.emptyTitle', 'No agents yet')}
            </AgentHomeNote>
            <Button size="xs" variant="outline" onClick={() => openTaskPage()}>
              {translate('teamSidebar.add.fromTicket', 'Start from a ticket')}
            </Button>
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.key} data-agent-home-host={group.key} className="flex flex-col">
              <p className="truncate pb-0.5 pt-1 text-[11px] text-muted-foreground">
                {group.label}
                {group.reachable ? '' : ` · ${translate('teamSidebar.host.offline', 'Offline')}`}
              </p>
              {group.members.map((card) => (
                <button
                  key={card.paneKey}
                  type="button"
                  data-agent-home-member={card.paneKey}
                  onClick={() =>
                    selectTeamSidebarRow({
                      kind: 'member',
                      paneKey: card.paneKey,
                      worktreeId: card.worktreeId
                    })
                  }
                  className={ROW_BUTTON}
                >
                  <SidebarTeamAgentRow
                    row={{ role: 'member', card }}
                    look={look}
                    showPr
                    now={now}
                    since={card.since}
                    lines={{
                      activity: sidebarTeamRowActivity({ role: 'member', card }),
                      extra: null
                    }}
                  />
                </button>
              ))}
            </div>
          ))
        )}
      </AgentHomeSection>
      <div data-agent-home-section="queue" className="pt-2 empty:hidden">
        <TeamPanelQueueSection entries={teamQueueEntriesOf(team)} />
      </div>
      <AgentProjectSection project={project} />
    </>
  )
}

function MemberHome({
  member,
  project
}: {
  member: TeamMemberCard
  project: { repoId: string; name: string } | null
}): React.JSX.Element {
  const now = useNow(30_000)
  const setRightSidebarTab = useAppStore((s) => s.setRightSidebarTab)
  const line = teamMemberCardLine(member)
  const name = member.ticket ? `${member.name} · ${member.ticket.identifier}` : member.name
  // Why: a member with no ticket, branch, PR or report would show a bare heading; its terminal is what is left to see.
  const workEmpty =
    !member.ticket?.title && !member.pr && !member.branch && !member.summary && !member.needsYou
  // Why the terminal for a permission: only its pane can answer it, and the Inbox does not hold it.
  const answer = !member.needsYou ? null : member.ask?.kind === 'permission' ? (
    <Button size="xs" onClick={() => void openTeamSession(member, member.name)}>
      {translate('teamPanel.card.answerInTerminal', 'Answer in its terminal')}
    </Button>
  ) : member.ask ? (
    <Button
      size="xs"
      onClick={() => {
        setRightSidebarTab('team')
        useTeamPanelTabStore.getState().select('inbox')
      }}
    >
      {translate('teamPanel.card.answerInInbox', 'Answer in Inbox')}
    </Button>
  ) : null
  return (
    <>
      <AgentHomeHeader
        role="member"
        facts={member}
        characterKey={member.characterKey}
        title={name}
        line={line.text}
        lineAsks={line.attention}
        repoId={project?.repoId ?? null}
        actions={
          <TeamSidebarMemberActions
            card={member}
            offline={member.host.kind === 'remote' && !member.host.reachable}
          />
        }
      />
      <div data-agent-home-meta="" className="px-3">
        <MetaLine
          model={teamModelText(member.model)}
          parts={[
            member.flowPhase ? teamPhaseText(member.flowPhase, member.pr?.state) : null,
            member.since !== null ? teamAgeText(member.since, now) : null
          ]}
        />
      </div>
      <AgentHomeSection id="work" title={translate('teamSidebar.agent.work', 'Work')}>
        {workEmpty ? (
          <div data-agent-home-empty="work" className="flex items-center justify-between gap-2">
            <AgentHomeNote>
              {translate('teamSidebar.agent.workEmpty', 'No report or PR yet')}
            </AgentHomeNote>
            <Button
              size="xs"
              variant="outline"
              onClick={() => void openTeamSession(member, member.name)}
            >
              {translate('teamPanel.card.openTerminal', 'Open terminal')}
            </Button>
          </div>
        ) : (
          <div className="-mx-3">
            <TeamMemberCardDetail card={member} now={now} answer={answer} />
          </div>
        )}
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
      <AgentProjectSection project={project} />
    </>
  )
}

/** A member's face draws with the scene's painter, without the scene band the lead's Home leads with. */
function AgentFacePainter({
  team,
  style,
  children
}: {
  team: TeamPanelGameModel
  style: GamePanelStyle
  children: React.ReactNode
}): React.JSX.Element {
  const { timezone = 'local', ...scene } = team.scene
  const { painter } = useTeamScenePainter({ style, scene, timezone })
  return (
    <TeamScenePainterContext.Provider value={painter}>{children}</TeamScenePainterContext.Provider>
  )
}

/** The selected lead or member's Home, as upstream's bot Home: who it is, what it needs, its work, its project. */
export default function AgentHomePanel(): React.JSX.Element {
  const read = useTeamSidebarAgentCard()
  const look = useTeamPanelLook()
  const sceneStyle = useTeamSceneStyle()
  const diorama = useTeamSceneDiorama()
  if (read.state !== 'ready') {
    return (
      <div data-agent-home="" data-agent-home-state={read.state} className="p-3">
        <AgentHomeNote>
          {read.state === 'loading'
            ? translate('teamSidebar.agent.loading', 'Reading the team…')
            : read.state === 'gone'
              ? translate('teamSidebar.agent.gone', 'This agent is no longer on the team.')
              : translate('teamSidebar.agent.none', 'Select the lead or a member in Team.')}
        </AgentHomeNote>
      </div>
    )
  }
  const body =
    read.card.role === 'lead' ? (
      <LeadHome team={read.team} lead={read.card.lead} project={read.project} />
    ) : (
      <MemberHome member={read.card.member} project={read.project} />
    )
  return (
    <div
      data-agent-home=""
      data-agent-home-role={read.card.role}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-3 scrollbar-sleek"
    >
      {read.card.role === 'lead' && look === 'game' ? (
        <TeamPanelScene model={read.team} style={sceneStyle} diorama={diorama}>
          {body}
        </TeamPanelScene>
      ) : look === 'game' ? (
        <AgentFacePainter team={read.team} style={sceneStyle}>
          {body}
        </AgentFacePainter>
      ) : (
        body
      )}
    </div>
  )
}
