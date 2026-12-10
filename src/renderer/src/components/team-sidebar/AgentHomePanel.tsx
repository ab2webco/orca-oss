import React, { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { translate } from '@/i18n/i18n'
import { useNow } from '@/components/dashboard/useNow'
import { useTeamPanelLook } from '@/components/team-panel/use-team-panel-look'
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
import {
  useTeamSceneDiorama,
  useTeamSceneStyle
} from '@/components/team-scene/use-team-scene-style'
import type { TeamLeadCard, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { AgentHomeHeader, AgentHomeNote } from './agent-home-parts'
import { AgentHomeNow } from './agent-home-now'
import { AgentHomeAdvisorMark } from './agent-home-advisor-mark'
import { branchName } from '@/lib/git-utils'
import { AGENT_HOME_SCENE_HEIGHT, AgentHomeBandBar } from './agent-home-band-bar'
import { TeamDisplayCarousel } from '@/components/team-panel/TeamDisplayCarousel'
import { MemberHome } from './agent-home-member'
import { AgentHomeLeadUnnamed } from './agent-home-lead-unnamed'
import { TeamSubagentRows } from '@/components/team-panel/TeamSubagentRows'
import { TeamFactsGrid } from '@/components/team-panel/TeamMemberCardDetail'
import { TeamStewardSteps } from '@/components/team-panel/TeamStewardSteps'
import { backToLeadHome } from './agent-home-nav'
import { LeadInboxSections } from './agent-home-inbox'
import { AgentHomeLeadActions } from './agent-home-lead-actions'
import { AgentHomeLeadNotices } from './agent-home-lead-notices'
import { TeamDroppedSection } from '@/components/team-panel/TeamDroppedSection'
import { useTeamSidebarAgentCard } from './use-team-sidebar-agent-card'
import { useTeamSidebarStore } from './team-sidebar-store'
import { AgentFacePainter } from './agent-face-painter'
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
  const line = teamLeadCardLine(lead)
  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null)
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
        model={teamModelText(lead.model)}
        meta={[lead.branch ? branchName(lead.branch) : null]}
        actions={
          <>
            <AgentHomeAdvisorMark advisor={team.advisor} />
            <TeamOpenTerminalButton session={lead} name={lead.name} />
            {/* Why a slot: the actions' run line sits under the header, their menu in it. */}
            <span ref={setMenuSlot} data-agent-home-menu-slot="" className="contents" />
          </>
        }
      />
      {/* Why under the header, not in its icon row: its sentence and buttons need the Home's width. */}
      <AgentHomeLeadUnnamed lead={lead} />
      <TeamLeadRetireAction lead={lead} />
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
      <AgentHomeLeadActions team={team} menuSlot={menuSlot} />
      <AgentHomeLeadNotices team={team} />
      <LeadInboxSections team={team} focusRef={needsYouRef} />
      <AgentHomeNow members={team.members} look={look} now={now} />
      <div ref={queueRef} data-agent-home-section="queue" className="pt-2 empty:hidden">
        <TeamPanelQueueSection entries={teamQueueEntriesOf(team)} />
      </div>
      <TeamDroppedSection dropped={team.dropped} />
    </>
  )
}

/** The selected lead or member's Home, as upstream's bot Home: who it is, what it needs, its work, its project. */
export default function AgentHomePanel(): React.JSX.Element {
  // Why: the right sidebar is a memo boundary; without its own subscription the Home keeps its boot language.
  useTranslation()
  const read = useTeamSidebarAgentCard()
  const look = useTeamPanelLook()
  const sceneStyle = useTeamSceneStyle()
  const diorama = useTeamSceneDiorama()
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
          <AgentHomeBandBar team={read.team} look={look} />
          {look === 'game' ? (
            <TeamPanelScene
              model={read.team}
              style={sceneStyle}
              diorama={diorama}
              homeHeight={AGENT_HOME_SCENE_HEIGHT}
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
