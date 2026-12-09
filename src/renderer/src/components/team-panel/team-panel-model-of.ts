import { gameCharacterLevelOf } from '../../../../shared/orchestrator-game-characters'
import { DEFAULT_GAME_REWARD_WEIGHTS } from '../../../../shared/orchestrator-game-reward-weights'
import { translate } from '@/i18n/i18n'
import {
  gameOwnerQuestionTickets,
  type GameOwnerQuestion
} from '../../../../shared/orchestrator-game-owner-questions'
import type { OrchestratorGameState } from '../../../../shared/orchestrator-game-state'
import { gameMembersRunningOf, teamActionsOf } from '../../../../shared/team-panel-actions'
import { teamAdvisorRowOf } from '../../../../shared/team-panel-activity-rows'
import { teamCardsOf, type TeamCards } from '../../../../shared/team-panel-member-cards'
import { teamDroppedAgentsOf } from '../../../../shared/team-panel-dropped-agents'
import { teamMetricsOf } from '../../../../shared/team-panel-metrics'
import type {
  TeamAdvisorRow,
  TeamInboxCounts,
  TeamPanelGameModel,
  TeamSection
} from '../../../../shared/team-panel-model-types'
import {
  teamMachinesSectionOf,
  teamPrSectionOf,
  teamQueueSectionOf,
  type TeamPrFailureTexts
} from '../../../../shared/team-panel-work-tabs'
import { teamTodoTicketsOf } from '../../../../shared/team-todo-tickets'
import type { TeamXp } from '../../../../shared/team-xp-model'
import { teamPrNumberText } from './team-card-text'

const prFailureTexts = (): TeamPrFailureTexts => ({
  providerFailed: translate(
    'teamPanel.prs.providerFailed',
    'The provider did not answer. It retries on its own.'
  ),
  githubLimit: (minutes) =>
    translate(
      'teamPanel.prs.githubLimit',
      'GitHub API limit reached. It retries on its own in {{minutes}} min.',
      { minutes }
    )
})

function inboxOf(
  state: OrchestratorGameState,
  questions: readonly GameOwnerQuestion[] | null
): TeamSection<TeamInboxCounts> {
  if (!questions) {
    return { kind: 'unavailable' }
  }
  const inboxes = state.inboxes ?? []
  return {
    kind: 'ready',
    value: {
      forYou: questions.filter((one) => !one.answer).length,
      waiting: inboxes.reduce((sum, one) => sum + one.waiting.length, 0),
      // Why not 'lead': that inbox holds what waits on the lead, which Waiting already counts.
      threads: inboxes.filter((one) => one.key !== 'lead').length,
      answered: questions.filter((one) => one.answer).length
    }
  }
}

function advisorOf(state: OrchestratorGameState): TeamAdvisorRow | null {
  const advisor = state.agents.find((one) => one.isLeader)?.advisor
  return advisor ? teamAdvisorRowOf(advisor) : null
}

// Why null when absent: a host older than the saved plays publishes none, and none is not zero.
// Why the game's curve: the level is what the team earned, not a figure drawn here (ORCA-1094).
function teamXpOf(state: OrchestratorGameState, total: number | null | undefined): TeamXp | null {
  if (typeof total !== 'number') {
    return null
  }
  const recent = (state.teamXp?.recent ?? []).map(({ id, label, xp }) => ({ id, label, xp }))
  return {
    ...gameCharacterLevelOf(total),
    total,
    recent,
    earns: state.rewardWeights ?? DEFAULT_GAME_REWARD_WEIGHTS
  }
}

function arcadeOf(state: OrchestratorGameState): TeamPanelGameModel['arcade'] {
  return state.arcade
    ? {
        credits: state.arcade.credits,
        offerLabel: state.arcade.offer ? teamPrNumberText(state.arcade.offer) : null
      }
    : null
}

// Why: a folder has no worktree per member, so a card says where its member really runs.
const inFolderCardsOf = (cards: TeamCards): TeamCards => ({
  ...cards,
  members: cards.members.map((card) =>
    card.worktreeId === null || card.worktreeId === cards.lead.worktreeId
      ? { ...card, inFolder: true as const }
      : card
  )
})

/**
 * The Team model from the lead's own `game.state` and its owner questions; null with no lead.
 * XP comes from game.characters, read beside game.state, and stays empty when it is not.
 */
export function teamPanelModelOf(args: {
  repoId: string
  projectName: string
  state: OrchestratorGameState
  /** Every question the lead asked the user, answered or not; null when the host could not list them. */
  questions: readonly GameOwnerQuestion[] | null
  /** A folder workspace has no remote, so no PRs or queue. */
  isFolder?: boolean
  /** The project's characters XP summed; null when the host could not list them. */
  xp?: number | null
  /** The UI language, for the lead's default character name. */
  locale?: string
  /** game.leads lists the lead only because its pane could not be read (ORCA-1479). */
  leadUnproven?: boolean
}): TeamPanelGameModel | null {
  const { state, questions } = args
  const openTickets = new Set(
    (questions ?? []).flatMap((one) =>
      one.answer ? [] : gameOwnerQuestionTickets(one).map((ticket) => ticket.toUpperCase())
    )
  )
  const open = (questions ?? []).filter((one) => !one.answer)
  const oldest = open.toSorted((a, b) => a.askedAt.localeCompare(b.askedAt))[0]
  const read = teamCardsOf(
    state,
    openTickets,
    oldest ? { ticket: oldest.ticket } : null,
    args.locale
  )
  if (!read) {
    return null
  }
  const cards = args.isFolder ? inFolderCardsOf(read) : read
  const dropped = teamDroppedAgentsOf(state)
  const work = {
    // Why no host `panel`: it lags a toggle by a poll and, on a paired host, is that host's
    // settings; teamPanelModelWithSettings applies this window's instead.
    state: { ...state, panel: undefined },
    members: cards.members,
    isFolder: args.isFolder === true,
    texts: prFailureTexts(),
    now: Date.now()
  }
  return {
    kind: 'team',
    repoId: args.repoId,
    projectName: args.projectName,
    lead: args.leadUnproven ? { ...cards.lead, unproven: true } : cards.lead,
    advisor: advisorOf(state),
    members: cards.members,
    ...(dropped.length > 0 ? { dropped } : {}),
    metrics: teamMetricsOf(state),
    xp: teamXpOf(state, args.xp),
    arcade: arcadeOf(state),
    stopped: state.stopped
      ? {
          since: state.stopped.since,
          by: state.stopped.by,
          membersRunning: gameMembersRunningOf(state)
        }
      : null,
    // Why guarded: a paired host on an older build may send neither.
    scene: {
      id: typeof state.config?.scene === 'string' ? state.config.scene : null,
      extensions: state.extensions?.scenes ?? [],
      ...(typeof state.config?.timezone === 'string' ? { timezone: state.config.timezone } : {}),
      ...(typeof state.config?.sceneTheme === 'string' ? { theme: state.config.sceneTheme } : {})
    },
    actions: teamActionsOf(state),
    todo: teamTodoTicketsOf(state, cards.members),
    ...(state.lead?.agent ? { memberAgent: state.lead.agent } : {}),
    ...(state.staleSources?.length ? { staleSources: state.staleSources } : {}),
    inbox: inboxOf(state, questions),
    prs: teamPrSectionOf(work),
    queue: teamQueueSectionOf(work),
    machines: teamMachinesSectionOf({ state: work.state, members: cards.members })
  }
}

/** What the panel's poll reads for one model; the window adds its own folder and language. */
export type TeamPanelModelReads = Omit<
  Parameters<typeof teamPanelModelOf>[0],
  'isFolder' | 'locale'
>
