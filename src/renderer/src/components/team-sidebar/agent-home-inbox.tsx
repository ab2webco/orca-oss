import React, { useMemo } from 'react'
import { ChevronRight } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useGameOwnerQuestions } from '@/components/game-inbox/useGameOwnerQuestions'
import { useGameInboxThreads } from '@/components/game-inbox/useGameInboxThreads'
import { useOtherGameInboxGroups } from '@/components/game-inbox/use-other-game-inbox-groups'
import { GameOwnerQuestionCard } from '@/components/game-inbox/GameOwnerQuestionCard'
import { GameInboxUndelivered } from '@/components/game-inbox/GameInboxUndelivered'
import { GameMemberOverride } from '@/components/game-inbox/GameMemberReplyForm'
import {
  openTeamInboxAgent,
  teamInboxAgentQuestionsOf
} from '@/components/team-panel/team-panel-inbox-agents'
import {
  TeamInboxAgentCard,
  TeamInboxAnsweredRows,
  TeamInboxWaitingRows
} from '@/components/team-panel/team-panel-inbox-items'
import { TeamInboxOtherProjects } from '@/components/team-panel/team-panel-inbox-other-projects'
import { TeamInboxDismiss } from '@/components/team-panel/team-panel-inbox-dismiss'
import { useTeamInboxAgentAnswersHere } from '@/components/team-panel/team-panel-inbox-agent-answers'
import { answerTeamInboxAgentOf } from '@/components/team-panel/team-panel-inbox-tab'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { TeamSidebarSectionLabel } from './team-sidebar-sections'
import { AgentHomeThreads } from './agent-home-messages'
import { useLeadInboxScope } from './use-lead-inbox-scope'

function useMemberNames(team: TeamPanelGameModel): ReadonlyMap<string, string> {
  return useMemo(
    () =>
      new Map(
        team.members.flatMap((one) => (one.ticket ? [[one.ticket.identifier, one.name]] : []))
      ),
    [team.members]
  )
}

/**
 * The lead Home's Needs you and its answered list: every question for the person and every member
 * waiting on an answer, in one place now that the Inbox tab is gone (ORCA-1652).
 */
export function LeadInboxSections({
  team,
  focusRef
}: {
  team: TeamPanelGameModel
  /** Where a left-panel pointer brings focus. */
  focusRef: React.Ref<HTMLDivElement>
}): React.JSX.Element {
  const scope = useLeadInboxScope(team.lead.worktreeId)
  const read = useGameOwnerQuestions(scope, { all: true })
  const { open, answered } = useMemo(() => {
    const done = read.questions.filter((one) => one.answer)
    done.sort((a, b) => (b.answer?.at ?? '').localeCompare(a.answer?.at ?? ''))
    return { open: read.questions.filter((one) => !one.answer), answered: done }
  }, [read.questions])
  const threads = useGameInboxThreads(scope, true)
  const otherGroups = useOtherGameInboxGroups()
  const agentAnswers = useTeamInboxAgentAnswersHere()
  const liveState = useAppStore(
    useShallow((s) => ({
      agentStatusByPaneKey: s.agentStatusByPaneKey,
      tabsByWorktree: s.tabsByWorktree,
      ptyIdsByTabId: s.ptyIdsByTabId,
      terminalLayoutsByTabId: s.terminalLayoutsByTabId
    }))
  )
  const agentQuestions = useMemo(
    () => teamInboxAgentQuestionsOf(team, liveState),
    [team, liveState]
  )
  const memberNames = useMemberNames(team)
  const projectUnread =
    team.inbox.kind === 'ready' ? (team.inbox.value.projectUnread ?? null) : null
  const yourAnswer = translate('teamPanel.inbox.yourAnswer', 'Your answer')
  const replyTo = (item: { id: string; ticket: string }) => (text: string) =>
    threads.reply({ id: item.id, text, ticket: item.ticket })
  const needsCount = agentQuestions.length + open.length + threads.waiting.length
  const answeredCount = answered.length + threads.answered.length + agentAnswers.length
  return (
    <>
      <div
        ref={focusRef}
        data-agent-home-section="needs-you"
        className="flex flex-col empty:hidden"
      >
        {needsCount + read.undelivered.length > 0 || projectUnread ? (
          <>
            <TeamSidebarSectionLabel
              title={translate(
                'auto.components.game-inbox.GameOwnerQuestionCard.needsYou',
                'Needs you'
              )}
              count={needsCount}
            />
            <div className="flex flex-col gap-2 px-2">
              <GameInboxUndelivered questions={read.undelivered} />
              {projectUnread && open.length === 0 ? (
                <p role="status" className="break-words px-1 text-xs text-destructive">
                  {translate(
                    'teamPanel.inbox.projectUnread',
                    "Could not read this project's questions."
                  )}
                  {projectUnread.message ? ` ${projectUnread.message}` : ''}
                </p>
              ) : null}
              {agentQuestions.map((question) => (
                <TeamInboxAgentCard
                  key={question.paneKey}
                  question={question}
                  onOpen={openTeamInboxAgent}
                  onAnswer={answerTeamInboxAgentOf(question)}
                />
              ))}
              {open.map((question) => (
                <GameOwnerQuestionCard
                  key={question.id}
                  question={question}
                  placeholder={yourAnswer}
                  needsYou
                  onAnswer={(answer) => read.answer(question.id, answer)}
                />
              ))}
            </div>
            {threads.waiting.length > 0 ? (
              <div data-agent-home-waiting="" className="px-3">
                <TeamInboxWaitingRows
                  items={threads.waiting}
                  memberNames={memberNames}
                  now={Date.now()}
                  renderActions={(item) =>
                    // Why no Answer on a stuck row: the reply would be refused or reach nobody (ORCA-1482).
                    item.stuck ? (
                      <TeamInboxDismiss
                        id={item.id}
                        reason={item.stuck}
                        onDismiss={(note) => threads.dismiss({ id: item.id, note })}
                      />
                    ) : (
                      <GameMemberOverride
                        id={item.id}
                        ticket={item.ticket}
                        placeholder={yourAnswer}
                        label={translate('teamPanel.inbox.answer', 'Answer')}
                        onReply={replyTo(item)}
                      />
                    )
                  }
                />
              </div>
            ) : null}
          </>
        ) : null}
      </div>
      <div className="px-3">
        <TeamInboxOtherProjects groups={otherGroups} placeholder={yourAnswer} />
      </div>
      {/* Why not a member's: those show on that member's Home, where its ticket is. */}
      <AgentHomeThreads threads={threads.threads.filter((one) => !memberNames.has(one.ticket))} />
      {answeredCount > 0 ? (
        <Collapsible data-agent-home-answered="" className="group/answered px-3 pt-2">
          <CollapsibleTrigger className="flex w-full items-center gap-1 rounded-sm py-1 text-left text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
            <ChevronRight
              aria-hidden
              className="size-3.5 shrink-0 transition-transform motion-reduce:transition-none group-data-[state=open]/answered:rotate-90"
            />
            {translate('teamPanel.inbox.answered', 'Answered')}
            <span className="tabular-nums">{answeredCount}</span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <TeamInboxAnsweredRows
              agents={agentAnswers}
              yours={answered}
              lead={threads.answered}
              now={Date.now()}
              renderOverride={(item) => (
                <GameMemberOverride
                  id={item.id}
                  ticket={item.ticket}
                  placeholder={yourAnswer}
                  onReply={replyTo(item)}
                />
              )}
            />
          </CollapsibleContent>
        </Collapsible>
      ) : null}
    </>
  )
}
