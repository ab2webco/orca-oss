import React, { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { translate } from '@/i18n/i18n'
import { useNow } from '@/components/dashboard/useNow'
import { useTeamPanelLook } from '@/components/team-panel/use-team-panel-look'
import { teamModelText } from '@/components/team-panel/team-card-text'
import { TeamOpenTerminalButton } from '@/components/team-panel/TeamOpenTerminalButton'
import { TeamLeadRetireAction } from '@/components/team-panel/TeamLeadRetireAction'
import { teamLeadStatusOf } from '@/components/team-panel/team-agent-status'
import {
  TeamReadError,
  TeamReadNoticeConnected
} from '@/components/team-panel/team-panel-read-error'
import { TeamStaleNotice } from '@/components/team-panel/team-panel-stale-notice'
import { useTeamStopResume } from '@/components/team-panel/use-team-stop-resume'
import { useTeamLeadPrompt } from '@/components/team-panel/use-team-lead-prompt'
import type { TeamLeadMenuItem } from '@/components/team-panel/TeamActionMenu'
import { TeamPanelScene } from '@/components/team-scene/TeamPanelScene'
import {
  useTeamSceneDiorama,
  useTeamSceneStyle
} from '@/components/team-scene/use-team-scene-style'
import type { TeamLeadCard, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { AgentHomeHeader, AgentHomeNote } from './agent-home-parts'
import { AgentHomeNow } from './agent-home-now'
import { AgentHomeAdvisorMark } from './agent-home-advisor-mark'
import { AgentHomeStewardMark } from './agent-home-steward-mark'
import { AgentHomeLeadDetail } from './agent-home-lead-detail'
import { LeadPage } from './agent-home-lead-page'
import { AGENT_HOME_SCENE_HEIGHT, AgentHomeBandBar } from './agent-home-band-bar'
import { TeamDisplayCarousel } from '@/components/team-panel/TeamDisplayCarousel'
import { MemberHome } from './agent-home-member'
import { backToLeadHome } from './agent-home-nav'
import { AgentHomeLeadActions } from './agent-home-lead-actions'
import { AgentHomeNeedsYouLine, AgentHomeQueueLine } from './agent-home-lead-lines'
import { leadHomeStatusOf } from './agent-home-lead-status'
import { useTeamLeadFacts } from './use-team-lead-facts'
import { openLeadInbox, openLeadTab } from './team-sidebar-lead-home'
import { useTeamSidebarAgentCard } from './use-team-sidebar-agent-card'
import { AgentFacePainter } from './agent-face-painter'
import { AgentHomeSkeleton } from './team-sidebar-skeleton'
import { AgentHomeElsewhere } from './agent-home-elsewhere'

function LeadHome({
  team,
  lead,
  project,
  display,
  onOpen
}: {
  team: TeamPanelGameModel
  lead: TeamLeadCard
  project: { repoId: string; name: string } | null
  /** The Display look draws above the header and shows the queue and alerts in Home's place. */
  display: boolean
  onOpen: () => void
}): React.JSX.Element {
  const now = useNow(30_000)
  const facts = useTeamLeadFacts(team)
  const displayOpen = useMemo(
    () => ({
      alerts: () => openLeadInbox(team.lead, 'pending'),
      queued: () => openLeadTab(team.lead, 'agent-prs')
    }),
    [team.lead]
  )
  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null)
  const status = leadHomeStatusOf(lead, team.stopped, lead.name)
  const onResume = useTeamStopResume(team)
  const sendToLead = useTeamLeadPrompt()
  // Why outside the memo: a language switch must rebuild the menu labels.
  const resumeLabel = translate('teamPanel.stopped.resume', 'Resume')
  const nameLabel = translate('teamPanel.lead.nameSetup', 'Name your lead')
  const leadItems = useMemo(() => {
    const items: TeamLeadMenuItem[] = []
    if (team.stopped && onResume) {
      items.push({
        id: 'resume',
        label: resumeLabel,
        onSelect: () => void onResume()
      })
    }
    if (lead.isNameDefault && sendToLead) {
      items.push({
        id: 'name',
        label: nameLabel,
        onSelect: () => void sendToLead('setup', '/orca-game:setup', nameLabel)
      })
    }
    return items
  }, [team.stopped, onResume, lead.isNameDefault, sendToLead, resumeLabel, nameLabel])
  return (
    <>
      {display ? <TeamDisplayCarousel model={team} facts={facts} open={displayOpen} /> : null}
      <AgentHomeHeader
        role="lead"
        facts={lead}
        tone={teamLeadStatusOf(lead).tone}
        characterKey={lead.characterKey}
        title={lead.name}
        line={status.text}
        lineAsks={false}
        repoId={project?.repoId ?? null}
        project={project?.name ?? null}
        model={teamModelText(lead.model)}
        // Why no steward mark here: the steward's face in the actions carries that move (ORCA-1692).
        meta={[lead.account?.email ?? null]}
        onOpen={onOpen}
        actions={
          <>
            <AgentHomeAdvisorMark advisor={team.advisor} />
            <AgentHomeStewardMark steward={lead.steward} now={now} />
            <TeamOpenTerminalButton session={lead} name={lead.name} />
            {/* Why a slot: the actions' run line sits under the header, their menu in it. */}
            <span ref={setMenuSlot} data-agent-home-menu-slot="" className="contents" />
          </>
        }
      />
      <AgentHomeLeadDetail lead={lead} now={now} />
      {/* Why here and not in the menu: with no lead pane the menu is gone, and Retire is the way out. */}
      <TeamLeadRetireAction lead={lead} />
      <AgentHomeLeadActions team={team} menuSlot={menuSlot} leadItems={leadItems} />
      <div data-agent-home-notices="" className="flex flex-col empty:hidden">
        <TeamReadNoticeConnected />
        <TeamStaleNotice sources={team.staleSources} />
      </div>
      {/* Why not with the Display: it shows the alerts and the queue, and each fact shows once (ORCA-1758). */}
      {display ? null : <AgentHomeNeedsYouLine team={team} facts={facts} />}
      <AgentHomeNow leadKey={lead.paneKey} members={team.members} now={now} />
      {display ? null : <AgentHomeQueueLine team={team} facts={facts} />}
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
  // Why the pane key: the lead's own page belongs to that lead; another lead opens on its Home.
  const [leadPage, setLeadPage] = useState<string | null>(null)
  if (read.state === 'loading') {
    return (
      <div data-agent-home="" data-agent-home-state="loading">
        <AgentHomeSkeleton label={translate('teamSidebar.agent.loading', 'Reading the team…')} />
      </div>
    )
  }
  if (read.state === 'error') {
    return (
      <div data-agent-home="" data-agent-home-state="error">
        <TeamReadError retry={read.retry} />
      </div>
    )
  }
  if (read.state === 'elsewhere') {
    return <AgentHomeElsewhere name={read.name} hostId={read.hostId} />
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
  const onLeadPage = read.card.role === 'lead' && leadPage === read.card.lead.paneKey
  const body =
    read.card.role === 'lead' ? (
      onLeadPage ? (
        <LeadPage
          team={read.team}
          lead={read.card.lead}
          project={read.project}
          onBack={() => setLeadPage(null)}
        />
      ) : (
        <LeadHome
          team={read.team}
          lead={read.card.lead}
          project={read.project}
          display={look === 'display'}
          onOpen={() => setLeadPage(read.card.role === 'lead' ? read.card.lead.paneKey : null)}
        />
      )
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
        if (event.key === 'Escape' && onLeadPage && !event.defaultPrevented) {
          event.preventDefault()
          setLeadPage(null)
        } else if (
          event.key === 'Escape' &&
          read.card.role === 'member' &&
          !event.defaultPrevented
        ) {
          event.preventDefault()
          backToLeadHome(read.team.lead)
        }
      }}
    >
      {read.card.role === 'lead' && !onLeadPage && (look === 'game' || look === 'display') ? (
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
            body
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
