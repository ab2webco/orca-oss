import React from 'react'
import { useTranslation } from 'react-i18next'
import { TeamReadError } from '@/components/team-panel/team-panel-read-error'
import { translate } from '@/i18n/i18n'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { gameTeamThreadTicketsOf } from '@/components/game-inbox/GameTeamThreadTab'
import { useTeamPanelLook } from '@/components/team-panel/use-team-panel-look'
import { useTeamSceneStyle } from '@/components/team-scene/use-team-scene-style'
import { AgentFacePainter } from './agent-face-painter'
import { useTeamSidebarAgentCard } from './use-team-sidebar-agent-card'
import { AgentHomeNote } from './agent-home-parts'
import { AgentHomeSkeleton } from './team-sidebar-skeleton'
import { isTeamInboxTab, useTeamInboxStore } from './team-inbox-store'
import { useTeamInboxAgentAnswersHere } from '@/components/team-panel/team-panel-inbox-agent-answers'
import {
  TeamInboxAnswered,
  TeamInboxMessages,
  TeamInboxPending,
  useTeamInboxRead
} from './team-inbox-parts'

function TabLabel({ label, count }: { label: string; count: number }): React.JSX.Element {
  return (
    <>
      {label}
      {count > 0 ? (
        <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">{count}</span>
      ) : null}
    </>
  )
}

function TeamInbox({ team }: { team: TeamPanelGameModel }): React.JSX.Element {
  const inbox = useTeamInboxRead(team)
  const tab = useTeamInboxStore((s) => s.tab)
  const thread = useTeamInboxStore((s) => s.thread)
  const show = useTeamInboxStore((s) => s.show)
  const agentAnswers = useTeamInboxAgentAnswersHere()
  const answeredCount = inbox.answered.length + inbox.threads.answered.length + agentAnswers.length
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => isTeamInboxTab(value) && show(value)}
      className="min-h-0 flex-1 gap-0"
    >
      {/* Why scroll, not truncate: below the labels' width the tabs slide instead of losing words. */}
      <TabsList
        variant="line"
        className="h-9 w-full shrink-0 justify-start gap-0 overflow-x-auto border-b border-border px-1.5 [scrollbar-width:none]"
      >
        <TabsTrigger
          value="pending"
          data-team-inbox-tab="pending"
          className="flex-none gap-1 px-1.5 text-xs"
        >
          <TabLabel
            label={translate('teamSidebar.inbox.pending', 'Pending')}
            count={inbox.needsCount}
          />
        </TabsTrigger>
        <TabsTrigger
          value="messages"
          data-team-inbox-tab="messages"
          className="flex-none gap-1 px-1.5 text-xs"
        >
          <TabLabel
            label={translate('teamPanel.inbox.thread', 'Thread')}
            count={gameTeamThreadTicketsOf(inbox.threads.team.posts).length}
          />
        </TabsTrigger>
        <TabsTrigger
          value="answered"
          data-team-inbox-tab="answered"
          className="flex-none gap-1 px-1.5 text-xs"
        >
          <TabLabel
            label={translate('teamPanel.inbox.answered', 'Answered')}
            count={answeredCount}
          />
        </TabsTrigger>
      </TabsList>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pt-2 scrollbar-sleek">
        <TabsContent value="pending" className="pb-3">
          <TeamInboxPending team={team} inbox={inbox} />
        </TabsContent>
        <TabsContent value="messages" className="flex min-h-0 flex-1 flex-col">
          <TeamInboxMessages team={team} inbox={inbox} focusThread={thread} />
        </TabsContent>
        <TabsContent value="answered" className="pb-3">
          <TeamInboxAnswered inbox={inbox} />
        </TabsContent>
      </div>
    </Tabs>
  )
}

/** Bandeja: the team's one home of questions and messages, as its own right-sidebar tab (ORCA-1652). */
export default function AgentInboxPanel(): React.JSX.Element {
  // Why: the right sidebar is a memo boundary; without its own subscription Bandeja keeps its boot language.
  useTranslation()
  const read = useTeamSidebarAgentCard()
  const look = useTeamPanelLook()
  const sceneStyle = useTeamSceneStyle()
  if (read.state === 'loading') {
    return (
      <div data-team-inbox="" data-team-inbox-state="loading">
        <AgentHomeSkeleton label={translate('teamSidebar.agent.loading', 'Reading the team…')} />
      </div>
    )
  }
  if (read.state === 'error') {
    return (
      <div data-team-inbox="" data-team-inbox-state="error">
        <TeamReadError retry={read.retry} />
      </div>
    )
  }
  if (read.state !== 'ready') {
    return (
      <div data-team-inbox="" data-team-inbox-state={read.state} className="p-3">
        <AgentHomeNote>
          {translate('teamSidebar.agent.none', 'Select the lead or a member in Team.')}
        </AgentHomeNote>
      </div>
    )
  }
  return (
    <div data-team-inbox="" className="flex min-h-0 flex-1 flex-col">
      {/* Why the painter: the thread's posts draw each agent's own face, as the Home does (ORCA-1702). */}
      {look === 'game' ? (
        <AgentFacePainter team={read.team} style={sceneStyle}>
          <TeamInbox team={read.team} />
        </AgentFacePainter>
      ) : (
        <TeamInbox team={read.team} />
      )}
    </div>
  )
}
