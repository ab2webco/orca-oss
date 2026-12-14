import React from 'react'
import type {
  GameOwnerQuestion,
  GameOwnerReply
} from '../../../../shared/orchestrator-game-owner-questions'
import type { TeamInboxCounts } from '../../../../shared/team-panel-model-types'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TabStripEdgeCues, useTabStripCue } from './team-panel-tab-strip-cue'
import { translate } from '@/i18n/i18n'
import { useShallow } from 'zustand/react/shallow'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { teamPanelScopeKeyNow } from './use-team-panel-model'
import { GameOwnerQuestionCard } from '@/components/game-inbox/GameOwnerQuestionCard'
import {
  GameTeamThreadTab,
  gameTeamThreadTicketsOf
} from '@/components/game-inbox/GameTeamThreadTab'
import type { GameTeamThreadPeople } from '@/components/game-inbox/GameTeamThreadView'
import { GameInboxUndelivered } from '@/components/game-inbox/GameInboxUndelivered'
import { GameMemberOverride } from '@/components/game-inbox/GameMemberReplyForm'
import type {
  GameInboxThreadsWithTeam,
  GameMemberReply
} from '@/components/game-inbox/game-inbox-threads-client'
import {
  gameInboxTargetOf,
  type GameInboxScope
} from '@/components/game-inbox/game-owner-questions-client'
import { useGameOwnerQuestions } from '@/components/game-inbox/useGameOwnerQuestions'
import { useGitHubViewerAvatar } from '@/components/game-inbox/use-github-viewer-avatar'
import { useGameInboxThreads } from '@/components/game-inbox/useGameInboxThreads'
import {
  useOtherGameInboxGroups,
  type GameInboxQuestionGroup
} from '@/components/game-inbox/use-other-game-inbox-groups'
import type { TeamPanelTabBodyProps } from './team-panel-tab-definition'
import { TeamPanelMessageState } from './team-panel-section-state'
import {
  answerTeamInboxAgent,
  isOneTapQuestion,
  openTeamInboxAgent,
  teamInboxAgentQuestionsOf,
  type TeamInboxAgentQuestion
} from './team-panel-inbox-agents'
import {
  TeamInboxAgentCard,
  TeamInboxAnsweredRows,
  TeamInboxWaitingRows
} from './team-panel-inbox-items'
import { TeamInboxGroupLabel, TeamInboxOtherProjects } from './team-panel-inbox-other-projects'
import { TeamInboxDismiss } from './team-panel-inbox-dismiss'
import { teamThreadPeopleOf } from './team-thread-people'
import {
  recordTeamInboxAgentAnswer,
  useTeamInboxAgentAnswersHere,
  type TeamInboxAgentAnswer
} from './team-panel-inbox-agent-answers'

type InboxSubTab = 'for-you' | 'waiting' | 'threads' | 'answered'

const SUB_TAB =
  'h-[26px] flex-none rounded-md font-medium transition-colors data-[state=active]:bg-muted data-[state=active]:shadow-none dark:data-[state=active]:border-transparent dark:data-[state=active]:bg-muted'
// Why pb-24: each list scrolls itself and its last row must clear the floating trigger.
const LIST = 'mt-0 min-h-0 flex-1 overflow-y-auto px-3 pb-24 scrollbar-sleek'

export type TeamInboxViewProps = {
  projectName: string
  /** Set when this project's own questions were not read; other projects still show. */
  projectUnread: { message: string | null } | null
  questions: GameOwnerQuestion[]
  /** Answers the board still holds because no lead took them yet. */
  undelivered: GameOwnerQuestion[]
  onAnswer: (id: string, reply: GameOwnerReply) => Promise<void>
  otherGroups: GameInboxQuestionGroup[]
  threads: GameInboxThreadsWithTeam
  onReply: (reply: GameMemberReply) => Promise<void>
  /** Settles a waiting row no reply can settle, with the person's note. */
  onDismiss: (settle: { id: string; note: string }) => Promise<void>
  /** Sessions blocked on a question, read from agent status: a team's lead and members, or every solo one. */
  agentQuestions: TeamInboxAgentQuestion[]
  /** This project's questions you already answered, newest first. */
  answeredQuestions: GameOwnerQuestion[]
  /** Agent-pane questions answered from For you this session, newest first. */
  agentAnswers: TeamInboxAgentAnswer[]
  onOpenAgent: (question: TeamInboxAgentQuestion) => void
  /** Null when the question cannot be answered with one option from here. */
  answerAgentOf: (question: TeamInboxAgentQuestion) => ((optionIndex: number) => boolean) | null
  /** Each member's character name by ticket, so a waiting question says who asks. */
  memberNames: ReadonlyMap<string, string>
  /** Faces and names for the Team thread's posts. */
  people: GameTeamThreadPeople
  onPost: (post: { text: string; ticket?: string }) => Promise<void>
}

/** The full questions live only here: For you across projects and hosts, then the lead's mail. */
export function TeamInboxView(props: TeamInboxViewProps): React.JSX.Element {
  const { questions, otherGroups, threads, onReply, agentQuestions, answeredQuestions } = props
  const teamAsks = agentQuestions.filter((question) => question.asker !== undefined)
  const [tab, setTab] = React.useState<InboxSubTab>('for-you')
  // ORCA-1169: For you counts this project; other projects show theirs on their own heading.
  const forYou = agentQuestions.length + questions.length
  const elsewhere = otherGroups.some((group) => group.questions.length > 0)
  const forYouLabel = translate('teamPanel.inbox.forYou', 'For you')
  const threadsLabel = translate('teamPanel.inbox.thread', 'Thread')
  // Each sub-tab's full label, its short one, and its count.
  const subTabs: [InboxSubTab, string, string, number][] = [
    ['for-you', forYouLabel, forYouLabel, forYou],
    [
      'waiting',
      translate('teamPanel.inbox.waiting', 'Waiting'),
      translate('teamPanel.inbox.waitingShort', 'Waiting'),
      threads.waiting.length
    ],
    ['threads', threadsLabel, threadsLabel, gameTeamThreadTicketsOf(threads.team.posts).length],
    [
      'answered',
      translate('teamPanel.inbox.answered', 'Answered'),
      translate('teamPanel.inbox.answeredShort', 'Done'),
      threads.answered.length + answeredQuestions.length + props.agentAnswers.length
    ]
  ]
  // Why short: the panel can be about 200 px wide, where a longer placeholder is cut.
  const yourAnswer = translate('teamPanel.inbox.yourAnswer', 'Your answer')
  const reply = (item: { id: string; ticket: string }) => (text: string) =>
    onReply({ id: item.id, text, ticket: item.ticket })
  const agentCard = (question: TeamInboxAgentQuestion): React.JSX.Element => (
    <TeamInboxAgentCard
      key={question.paneKey}
      question={question}
      onOpen={props.onOpenAgent}
      onAnswer={props.answerAgentOf(question)}
    />
  )
  const nothing =
    subTabs.every(([, , , count]) => count === 0) &&
    threads.team.posts.length === 0 &&
    props.undelivered.length === 0 &&
    !elsewhere
  const empty = nothing && !props.projectUnread
  // Why empty in the key: the strip mounts when the first item arrives, with the same tab selected.
  const cue = useTabStripCue(tab, empty ? '' : subTabs.flat().join(), 4)
  const tight = cue.fit >= 2
  if (empty) {
    return (
      <TeamPanelMessageState
        title={translate('teamPanel.tabs.inbox.emptyTitle', 'Nothing waits for you')}
        text={translate(
          'teamPanel.tabs.inbox.emptyText',
          'When an agent asks you something, it shows here.'
        )}
      />
    )
  }
  return (
    <Tabs
      value={tab}
      onValueChange={(value) => setTab(value as InboxSubTab)}
      className="flex min-h-0 flex-1 flex-col gap-0"
      data-testid="team-panel-inbox"
    >
      {/* Why one line: V28 keeps the sub-tabs on one row; a narrow panel shortens labels, then drops zero counts, then all; the Inbox tab still shows For you's. */}
      <div className="relative shrink-0">
        <TabsList
          aria-label={translate('teamPanel.inbox.sections', 'Inbox sections')}
          {...cue.stripProps}
          className={`h-auto w-full shrink-0 flex-nowrap justify-start overflow-x-auto group-data-[orientation=horizontal]/tabs:h-auto rounded-none bg-transparent pt-2.5 pb-2 [scrollbar-width:none] ${cue.fit >= 3 ? 'gap-0 px-2' : tight ? 'gap-0.5 px-2' : 'gap-1 px-3'}`}
        >
          {subTabs.map(([id, label, short, count]) => (
            <TabsTrigger
              key={id}
              ref={id === tab ? cue.activeTrigger : undefined}
              value={id}
              aria-label={cue.fit >= 1 ? `${label} ${count}` : undefined}
              className={`${SUB_TAB} ${tight ? 'gap-0.5 px-1 text-[11px]' : 'gap-1 px-1.5 text-xs'}`}
            >
              {cue.fit >= 1 ? short : label}
              {cue.fit < 3 || (cue.fit === 3 && count > 0) ? (
                <span className="tabular-nums">{count}</span>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabStripEdgeCues overflow={cue.overflow} />
      </div>
      <TabsContent value="for-you" className={`${LIST} space-y-2`}>
        <GameInboxUndelivered questions={props.undelivered} />
        {/* Why only with none read: the tab's own read may succeed where the model's failed. */}
        {props.projectUnread && questions.length === 0 ? (
          <div role="status" className="space-y-1 pt-2 text-xs text-muted-foreground">
            <p className="font-medium text-destructive">
              {translate(
                'teamPanel.inbox.projectUnread',
                "Could not read this project's questions."
              )}
            </p>
            {props.projectUnread.message ? (
              <p className="break-words">{props.projectUnread.message}</p>
            ) : null}
          </div>
        ) : null}
        {agentQuestions.flatMap((question) =>
          question.asker === undefined ? [agentCard(question)] : []
        )}
        {teamAsks.length + questions.length > 0 ? (
          <section className="space-y-2" data-team-inbox-project="active">
            <TeamInboxGroupLabel
              title={props.projectName}
              place={translate('teamPanel.inbox.thisProject', 'this project')}
            />
            {teamAsks.map(agentCard)}
            {questions.map((question) => (
              <GameOwnerQuestionCard
                key={question.id}
                question={question}
                placeholder={yourAnswer}
                needsYou
                onAnswer={(answer) => props.onAnswer(question.id, answer)}
              />
            ))}
          </section>
        ) : null}
        {forYou === 0 && !props.projectUnread ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            {translate('teamPanel.inbox.forYouEmpty', 'No questions are waiting for you.')}
          </p>
        ) : null}
        <TeamInboxOtherProjects groups={otherGroups} placeholder={yourAnswer} />
      </TabsContent>
      <TabsContent value="waiting" className={LIST}>
        <TeamInboxWaitingRows
          items={threads.waiting}
          memberNames={props.memberNames}
          now={Date.now()}
          renderActions={(item) =>
            // Why no Answer on a stuck row: the reply would be refused or reach nobody (ORCA-1482).
            item.stuck ? (
              <TeamInboxDismiss
                id={item.id}
                reason={item.stuck}
                onDismiss={(note) => props.onDismiss({ id: item.id, note })}
              />
            ) : (
              <GameMemberOverride
                id={item.id}
                ticket={item.ticket}
                placeholder={yourAnswer}
                label={translate('teamPanel.inbox.answer', 'Answer')}
                onReply={reply(item)}
              />
            )
          }
        />
      </TabsContent>
      <TabsContent value="threads" className="mt-0 flex min-h-0 flex-1 flex-col">
        <GameTeamThreadTab
          team={threads.team}
          people={props.people}
          onReply={onReply}
          onPost={props.onPost}
        />
      </TabsContent>
      <TabsContent value="answered" className={LIST}>
        <TeamInboxAnsweredRows
          agents={props.agentAnswers}
          yours={answeredQuestions}
          lead={threads.answered}
          now={Date.now()}
          renderOverride={(item) => (
            <GameMemberOverride
              id={item.id}
              ticket={item.ticket}
              placeholder={yourAnswer}
              onReply={reply(item)}
            />
          )}
        />
      </TabsContent>
    </Tabs>
  )
}

/** One tap from For you; a sent answer joins this session's Answered list. */
export function answerTeamInboxAgentOf(
  question: TeamInboxAgentQuestion
): ((index: number) => boolean) | null {
  if (!isOneTapQuestion(question)) {
    return null
  }
  return (index) => {
    const sent = answerTeamInboxAgent(question, index)
    if (!sent) {
      toast.error(
        translate('teamPanel.inbox.answerFailed', 'Could not send the answer. Open the terminal.')
      )
      return sent
    }
    // Why the panel's scope, not the agent's: a member on another host answers into its team's list.
    const scope = teamPanelScopeKeyNow()
    if (scope) {
      recordTeamInboxAgentAnswer({
        question: question.text,
        answer: question.options[index] ?? '',
        scope
      })
    }
    return sent
  }
}

export function TeamPanelInboxTab({
  value,
  model
}: TeamPanelTabBodyProps<TeamInboxCounts>): React.JSX.Element {
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const hostId = useAppStore((s) => s.activeWorkspaceExecutionHostId)
  const scope = React.useMemo<GameInboxScope | null>(
    () => (worktreeId ? { target: gameInboxTargetOf(hostId), worktreeId } : null),
    [worktreeId, hostId]
  )
  const projectName = useAppStore((s) => {
    const repoId = s.activeWorktreeId ? s.getKnownWorktreeById(s.activeWorktreeId)?.repoId : null
    return s.repos.find((repo) => repo.id === repoId)?.displayName ?? ''
  })
  const read = useGameOwnerQuestions(scope, { all: true })
  const { open, answered } = React.useMemo(() => {
    const done = read.questions.filter((one) => one.answer)
    done.sort((a, b) => (b.answer?.at ?? '').localeCompare(a.answer?.at ?? ''))
    return { open: read.questions.filter((one) => !one.answer), answered: done }
  }, [read.questions])
  // Why open: the tab follows every message while it is shown.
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
  const agentQuestions = React.useMemo(
    () => teamInboxAgentQuestionsOf(model, liveState),
    [model, liveState]
  )
  const memberNames = React.useMemo(
    () =>
      new Map(
        model.kind === 'team'
          ? model.members.flatMap((one) => (one.ticket ? [[one.ticket.identifier, one.name]] : []))
          : []
      ),
    [model]
  )
  const ownerAvatarUrl = useGitHubViewerAvatar()
  const people = React.useMemo(
    () => ({ ...teamThreadPeopleOf(model), ownerAvatarUrl }),
    [model, ownerAvatarUrl]
  )
  return (
    <TeamInboxView
      projectName={model.kind === 'team' ? model.projectName : projectName}
      projectUnread={value.projectUnread ?? null}
      questions={open}
      undelivered={read.undelivered}
      onAnswer={read.answer}
      otherGroups={otherGroups}
      threads={threads}
      onReply={threads.reply}
      onDismiss={threads.dismiss}
      agentQuestions={agentQuestions}
      answeredQuestions={answered}
      agentAnswers={agentAnswers}
      onOpenAgent={openTeamInboxAgent}
      answerAgentOf={answerTeamInboxAgentOf}
      memberNames={memberNames}
      people={people}
      onPost={threads.post}
    />
  )
}
