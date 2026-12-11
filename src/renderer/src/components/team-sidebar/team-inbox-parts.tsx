import React, { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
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
import { AgentHomeThreads } from './agent-home-messages'
import { useLeadInboxScope } from './use-lead-inbox-scope'
import { TeamDroppedSection } from '@/components/team-panel/TeamDroppedSection'

function useMemberNames(team: TeamPanelGameModel): ReadonlyMap<string, string> {
  return useMemo(
    () =>
      new Map(
        team.members.flatMap((one) => (one.ticket ? [[one.ticket.identifier, one.name]] : []))
      ),
    [team.members]
  )
}

export type TeamInboxRead = ReturnType<typeof useTeamInboxRead>

/** Everything Bandeja shows, read once: questions, members waiting, threads and answers (ORCA-1652). */
export function useTeamInboxRead(team: TeamPanelGameModel) {
  const scope = useLeadInboxScope(team.lead.worktreeId)
  const read = useGameOwnerQuestions(scope, { all: true })
  const { open, answered } = useMemo(() => {
    const done = read.questions.filter((one) => one.answer)
    done.sort((a, b) => (b.answer?.at ?? '').localeCompare(a.answer?.at ?? ''))
    return { open: read.questions.filter((one) => !one.answer), answered: done }
  }, [read.questions])
  const threads = useGameInboxThreads(scope, true)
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
  return {
    read,
    open,
    answered,
    threads,
    agentQuestions,
    needsCount: agentQuestions.length + open.length + threads.waiting.length
  }
}

/** What waits for the person: questions, members waiting on an answer, other projects, dropped sessions. */
export function TeamInboxPending({
  team,
  inbox
}: {
  team: TeamPanelGameModel
  inbox: TeamInboxRead
}): React.JSX.Element {
  const { read, open, threads, agentQuestions, needsCount } = inbox
  const otherGroups = useOtherGameInboxGroups()
  const memberNames = useMemberNames(team)
  const projectUnread =
    team.inbox.kind === 'ready' ? (team.inbox.value.projectUnread ?? null) : null
  const yourAnswer = translate('teamPanel.inbox.yourAnswer', 'Your answer')
  const replyTo = (item: { id: string; ticket: string }) => (text: string) =>
    threads.reply({ id: item.id, text, ticket: item.ticket })
  const empty =
    needsCount + read.undelivered.length === 0 &&
    !projectUnread &&
    otherGroups.length === 0 &&
    (team.dropped?.length ?? 0) === 0
  return (
    <div data-team-inbox-part="pending" className="flex flex-col gap-2">
      {empty ? (
        <p data-team-inbox-empty="" className="px-3 py-2 text-xs text-muted-foreground">
          {translate('teamPanel.tabs.inbox.emptyTitle', 'Nothing waits for you')}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 px-2 empty:hidden">
        <GameInboxUndelivered questions={read.undelivered} />
        {projectUnread && open.length === 0 ? (
          <p role="status" className="break-words px-1 text-xs text-destructive">
            {translate('teamPanel.inbox.projectUnread', "Could not read this project's questions.")}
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
      <div className="px-3 empty:hidden">
        <TeamInboxOtherProjects groups={otherGroups} placeholder={yourAnswer} />
      </div>
      <TeamDroppedSection dropped={team.dropped} />
    </div>
  )
}

/** Every thread with the lead, its own and its members', named by who wrote last. */
export function TeamInboxMessages({
  team,
  inbox,
  focusThread
}: {
  team: TeamPanelGameModel
  inbox: TeamInboxRead
  focusThread: string | null
}): React.JSX.Element {
  const memberNames = useMemberNames(team)
  const threads = inbox.threads.threads
  return (
    <div data-team-inbox-part="messages" className="flex flex-col">
      {threads.length === 0 ? (
        <p data-team-inbox-empty="" className="px-3 py-2 text-xs text-muted-foreground">
          {translate('teamSidebar.inbox.noMessages', 'No messages yet')}
        </p>
      ) : (
        <AgentHomeThreads
          threads={threads}
          memberNames={memberNames}
          leadName={team.lead.name}
          openThread={focusThread}
        />
      )}
    </div>
  )
}

/** What the person, the lead and the agents answered, newest first. */
export function TeamInboxAnswered({ inbox }: { inbox: TeamInboxRead }): React.JSX.Element {
  const agentAnswers = useTeamInboxAgentAnswersHere()
  const { answered, threads } = inbox
  const yourAnswer = translate('teamPanel.inbox.yourAnswer', 'Your answer')
  const empty = agentAnswers.length + answered.length + threads.answered.length === 0
  return (
    <div data-team-inbox-part="answered" className="flex flex-col px-3">
      {empty ? (
        <p data-team-inbox-empty="" className="px-3 py-2 text-xs text-muted-foreground">
          {translate('teamSidebar.inbox.noAnswered', 'Nothing answered yet')}
        </p>
      ) : (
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
              onReply={(text) => threads.reply({ id: item.id, text, ticket: item.ticket })}
            />
          )}
        />
      )}
    </div>
  )
}
