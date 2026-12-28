import { agentToolLabelOf } from './agent-tool-label'
import { isAskUserQuestionTool } from './agent-question-answered-intent'
import type { GameAgent, GameReview } from './orchestrator-game-state'
import type { TeamCondition, TeamMemberAsk, TeamMemberCard } from './team-panel-model-types'

// Why one module: the desktop cards, the phone's rows and the scene must state one derived truth
// about a member (ORCA-1205, ORCA-1231).

type Work = { review: GameReview | null; workItem: GameAgent['workItem'] | null }

const isOpenReview = (review: { state: string } | null | undefined): boolean =>
  review?.state === 'open' || review?.state === 'draft'

export const isFinishedWork = (work: Work): boolean =>
  work.review?.state === 'merged' || work.workItem?.statusGroup === 'done'

export const isRedCiReview = (review: GameReview | null): boolean =>
  isOpenReview(review) && review?.ci === 'failure'

/** A turn that ended is not finished work: "done" waits for a merge or green CI (ORCA-1205). */
export const shownConditionOf = (condition: TeamCondition, work: Work): TeamCondition =>
  condition !== 'done' ||
  isFinishedWork(work) ||
  (isOpenReview(work.review) && work.review?.ci === 'success')
    ? condition
    : 'idle'

/** The open PR's CI a member that stopped waits on; null while it works or has nothing to say. */
export function teamIdleCiOf(
  card: Pick<TeamMemberCard, 'condition' | 'liveAction' | 'pr'>
): 'failure' | 'pending' | null {
  const stopped = card.condition === 'idle' || card.condition === 'done'
  const ci = stopped && card.liveAction === null && isOpenReview(card.pr) ? card.pr?.ci : null
  return ci === 'failure' || ci === 'pending' ? ci : null
}

/**
 * A member a lead whose turn ended still waits on: one that works now. Its words, its badge and
 * its rows count this one set; a resting or finished member is not waited on (ORCA-1783).
 */
export const isWorkingMember = (card: Pick<TeamMemberCard, 'status'>): boolean =>
  card.status === 'working'

/** How many members work now, the one count a lead's words and working badge show. */
export const workingMemberCount = (cards: readonly Pick<TeamMemberCard, 'status'>[]): number =>
  cards.filter(isWorkingMember).length

/**
 * What a member waits on the person for. Why the Inbox first: an answer there is what it waits on;
 * and a question in its pane is the Inbox's too, as For you lists and answers it from agent status.
 */
export function memberAskOf(agent: GameAgent, inboxQuestion: boolean): TeamMemberAsk | null {
  if (inboxQuestion) {
    return { kind: 'inbox' }
  }
  if (agent.state !== 'waiting' || agent.limit?.loggedOut) {
    return null
  }
  return isAskUserQuestionTool(agent.toolName ?? undefined)
    ? { kind: 'inbox' }
    : { kind: 'permission', tool: agent.toolName ? agentToolLabelOf(agent.toolName) : null }
}

const orderNameOf = (card: Pick<TeamMemberCard, 'name' | 'paneKey'>): string =>
  card.name ?? card.paneKey

/**
 * The order a team lists its members in, open or not: who needs the person first, the rest by name,
 * so no row moves under the person's pointer when a member starts or stops working (ORCA-1783).
 */
export function teamMemberOrder(
  a: Pick<TeamMemberCard, 'needsYou' | 'name' | 'paneKey'>,
  b: Pick<TeamMemberCard, 'needsYou' | 'name' | 'paneKey'>
): number {
  return (
    Number(b.needsYou) - Number(a.needsYou) ||
    orderNameOf(a).localeCompare(orderNameOf(b), 'en', { numeric: true, sensitivity: 'base' }) ||
    (a.paneKey < b.paneKey ? -1 : a.paneKey > b.paneKey ? 1 : 0)
  )
}
