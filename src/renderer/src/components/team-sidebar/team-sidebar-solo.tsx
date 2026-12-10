import React, { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import {
  gameInboxTargetOf,
  type GameInboxScope
} from '@/components/game-inbox/game-owner-questions-client'
import { useGameOwnerQuestions } from '@/components/game-inbox/useGameOwnerQuestions'
import { GameOwnerQuestionCard } from '@/components/game-inbox/GameOwnerQuestionCard'
import {
  openTeamInboxAgent,
  teamInboxAgentQuestionsOf
} from '@/components/team-panel/team-panel-inbox-agents'
import { TeamInboxAgentCard } from '@/components/team-panel/team-panel-inbox-items'
import { answerTeamInboxAgentOf } from '@/components/team-panel/team-panel-inbox-tab'
import { AdvisorCardRow } from '@/components/team-panel/TeamAdvisorCardRow'
import { useTeamPanelSettings } from '@/components/team-panel/use-team-panel-look'
import type { TeamPanelSoloModel } from '../../../../shared/team-panel-model-types'
import { TeamSidebarSectionLabel } from './team-sidebar-sections'
import { teamSidebarOpenQuestions } from './team-sidebar-model'
import { TeamSidebarAnswered } from './team-sidebar-answered'
import { GameInboxUndelivered } from '@/components/game-inbox/GameInboxUndelivered'
import { useOtherGameInboxGroups } from '@/components/game-inbox/use-other-game-inbox-groups'
import { TeamInboxOtherProjects } from '@/components/team-panel/team-panel-inbox-other-projects'
import { useTeamInboxAgentAnswersHere } from '@/components/team-panel/team-panel-inbox-agent-answers'

// Why empty: with no lead nothing was answered by a lead.
const NO_LEAD_ANSWERS: [] = []

/**
 * With no lead there is no lead Home, so the left holds what the Inbox did for solo sessions: the
 * questions they ask and the advisor's line (ORCA-1652).
 */
export function TeamSidebarSolo({ model }: { model: TeamPanelSoloModel }): React.JSX.Element {
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const hostId = useAppStore((s) => s.activeWorkspaceExecutionHostId)
  const scope = useMemo<GameInboxScope | null>(
    () => (worktreeId ? { target: gameInboxTargetOf(hostId), worktreeId } : null),
    [worktreeId, hostId]
  )
  const read = useGameOwnerQuestions(scope, { all: true })
  const open = useMemo(() => teamSidebarOpenQuestions(read.questions), [read.questions])
  const answered = useMemo(() => {
    const done = read.questions.filter((one) => one.answer)
    return done.sort((a, b) => (b.answer?.at ?? '').localeCompare(a.answer?.at ?? ''))
  }, [read.questions])
  const agentAnswers = useTeamInboxAgentAnswersHere()
  const otherGroups = useOtherGameInboxGroups()
  const liveState = useAppStore(
    useShallow((s) => ({
      agentStatusByPaneKey: s.agentStatusByPaneKey,
      tabsByWorktree: s.tabsByWorktree,
      ptyIdsByTabId: s.ptyIdsByTabId,
      terminalLayoutsByTabId: s.terminalLayoutsByTabId
    }))
  )
  const agentQuestions = useMemo(
    () => teamInboxAgentQuestionsOf(model, liveState),
    [model, liveState]
  )
  const panel = useTeamPanelSettings()
  const pluginsOn = useAppStore((s) => s.settings?.pluginSystemEnabled === true)
  const advisor =
    panel.advisor && pluginsOn
      ? ((model.rows.find((row) => row.paneKey === model.selectedPaneKey) ?? model.rows[0])
          ?.advisor ?? null)
      : null
  const count = agentQuestions.length + open.length
  return (
    <div data-team-sidebar-solo="" className="flex flex-col empty:hidden">
      {count + read.undelivered.length > 0 ? (
        <section data-team-sidebar-section="needs-you">
          <TeamSidebarSectionLabel
            title={translate(
              'auto.components.game-inbox.GameOwnerQuestionCard.needsYou',
              'Needs you'
            )}
            count={count}
          />
          <div className="flex flex-col gap-2 px-2">
            <GameInboxUndelivered questions={read.undelivered} />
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
                placeholder={translate('teamSidebar.needsYou.placeholder', 'Answer')}
                needsYou
                onAnswer={(reply) => read.answer(question.id, reply)}
              />
            ))}
          </div>
        </section>
      ) : null}
      <div className="px-3 empty:hidden">
        <TeamInboxOtherProjects
          groups={otherGroups}
          placeholder={translate('teamSidebar.needsYou.placeholder', 'Answer')}
        />
      </div>
      <TeamSidebarAnswered
        agents={agentAnswers}
        yours={answered}
        lead={NO_LEAD_ANSWERS}
        now={Date.now()}
        renderOverride={() => null}
      />
      {advisor ? (
        <div data-team-sidebar-advisor="" className="pt-2">
          <AdvisorCardRow advisor={advisor} showName={false} />
        </div>
      ) : null}
    </div>
  )
}
