import React, { useEffect, useMemo, useRef } from 'react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useNow } from '@/components/dashboard/useNow'
import { useLocalHostName } from '@/lib/use-local-host-name'
import { useTeamPanelLook } from '@/components/team-panel/use-team-panel-look'
import { MetaLine } from '@/components/team-panel/TeamMemberCardRow'
import { teamModelText } from '@/components/team-panel/team-card-text'
import { TeamOpenTerminalButton } from '@/components/team-panel/TeamOpenTerminalButton'
import { TeamLeadRetireAction } from '@/components/team-panel/TeamLeadRetireAction'
import { teamLeadCardLine } from '@/components/team-panel/team-card-line'
import { teamLeadStatusOf } from '@/components/team-panel/team-agent-status'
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
import type { TeamLeadCard, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { AgentHomeHeader, AgentHomeNote, AgentHomeSection } from './agent-home-parts'
import { AGENT_HOME_SCENE_HEIGHT, AgentHomeBandBar } from './agent-home-band-bar'
import { TeamDisplayCarousel } from '@/components/team-panel/TeamDisplayCarousel'
import { MemberHome } from './agent-home-member'
import { backToLeadHome } from './agent-home-nav'
import { teamSidebarHostGroups } from './team-sidebar-model'
import { ROW_BUTTON } from './team-sidebar-sections'
import { LeadInboxSections } from './agent-home-inbox'
import { AgentHomeLeadActions } from './agent-home-lead-actions'
import { AgentHomeLeadNotices } from './agent-home-lead-notices'
import { TeamDroppedSection } from '@/components/team-panel/TeamDroppedSection'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { useTeamSidebarAgentCard } from './use-team-sidebar-agent-card'
import { useTeamSidebarStore } from './team-sidebar-store'
import { AgentProjectSection } from './agent-home-project-section'
import { AgentHomeSkeleton } from './team-sidebar-skeleton'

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
  const groups = useMemo(
    () => teamSidebarHostGroups(team.members, localHostName),
    [team.members, localHostName]
  )
  const line = teamLeadCardLine(lead)
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const needsYouRef = useRef<HTMLDivElement>(null)
  const queueRef = useRef<HTMLDivElement>(null)
  const homeFocus = useTeamSidebarStore((s) => s.homeFocus)
  // Why after paint: the pointer that asked may have just opened this Home.
  useEffect(() => {
    if (!homeFocus) {
      return
    }
    const target = homeFocus.target === 'needs-you' ? needsYouRef.current : queueRef.current
    const frame = requestAnimationFrame(() => {
      target?.scrollIntoView({ block: 'nearest' })
      if (homeFocus.target === 'needs-you') {
        target?.querySelector<HTMLElement>('button, textarea, input')?.focus()
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [homeFocus])
  return (
    <>
      <AgentHomeHeader
        role="lead"
        facts={lead}
        tone={teamLeadStatusOf(lead).tone}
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
      <div data-agent-home-meta="" className="px-3">
        <MetaLine model={teamModelText(lead.model)} parts={[lead.branch]} />
      </div>
      <AgentHomeLeadActions team={team} />
      <AgentHomeLeadNotices team={team} game={look === 'game'} />
      <LeadInboxSections team={team} focusRef={needsYouRef} />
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
      <div ref={queueRef} data-agent-home-section="queue" className="pt-2 empty:hidden">
        <TeamPanelQueueSection entries={teamQueueEntriesOf(team)} />
      </div>
      <TeamDroppedSection dropped={team.dropped} />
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
  const sceneExpanded = useTeamSidebarStore((s) => s.homeSceneExpanded)
  const toggleScene = useTeamSidebarStore((s) => s.toggleHomeScene)
  if (read.state === 'loading') {
    return (
      <div data-agent-home="" data-agent-home-state="loading">
        <AgentHomeSkeleton label={translate('teamSidebar.agent.loading', 'Reading the team…')} />
      </div>
    )
  }
  if (read.state !== 'ready') {
    return (
      <div data-agent-home="" data-agent-home-state={read.state} className="p-3">
        <AgentHomeNote>
          {read.state === 'gone'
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
      <MemberHome lead={read.team.lead} member={read.card.member} project={read.project} />
    )
  return (
    <div
      data-agent-home=""
      data-agent-home-role={read.card.role}
      // Why focusable: a click anywhere in Home puts focus here, so Esc reaches it and not the terminal.
      tabIndex={-1}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-3 outline-none scrollbar-sleek"
      onKeyDown={(event) => {
        // Why here: Esc steps back one level only while focus is in this Home, never in a terminal.
        if (event.key === 'Escape' && read.card.role === 'member' && !event.defaultPrevented) {
          event.preventDefault()
          backToLeadHome(read.team.lead)
        }
      }}
    >
      {read.card.role === 'lead' && (look === 'game' || look === 'display') ? (
        <>
          <AgentHomeBandBar
            team={read.team}
            look={look}
            expanded={sceneExpanded}
            onToggle={toggleScene}
          />
          {look === 'game' ? (
            <TeamPanelScene
              model={read.team}
              style={sceneStyle}
              diorama={diorama}
              compactHeight={sceneExpanded ? null : AGENT_HOME_SCENE_HEIGHT}
            >
              {body}
            </TeamPanelScene>
          ) : (
            <>
              <TeamDisplayCarousel model={read.team} />
              {body}
            </>
          )}
        </>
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
