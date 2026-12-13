import { gameFleetMembersOf, type GameFleetInput } from './orchestrator-game-fleet-verbs'
import { isFinishedMember } from './orchestrator-game-member-finished'
import { ticketOfMember } from './orchestrator-game-member-next'
import {
  gameOwnerQuestionCoversTicket,
  type GameOwnerQuestion
} from './orchestrator-game-owner-questions'
import type { GameAgent, OrchestratorGameState } from './orchestrator-game-state'
import { ticketInText } from './orchestrator-game-ticket-id'

/** What holds a ticket open: Orca refuses Done or Cancelled while any is left (ORCA-1667). */

/** Plane's state groups a move closes a ticket into. */
export const isClosingStateGroup = (group: string): boolean =>
  group === 'completed' || group === 'cancelled'

export type TicketCloseBlocker = {
  kind: 'pr' | 'member' | 'wait'
  text: string
}

export type TicketCloseInput = GameFleetInput &
  Pick<OrchestratorGameState, 'project'> &
  Partial<Pick<OrchestratorGameState, 'review' | 'workItem' | 'worktree' | 'role'>> & {
    /** Open questions to the person; absent when they could not be read. */
    ownerQuestions?: readonly GameOwnerQuestion[]
  }

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Whether a PR title or branch names this ticket among any others it names. */
export function textNamesTicket(text: string | null | undefined, ticket: string): boolean {
  const pattern = new RegExp(`(?:^|[^A-Z0-9])${escaped(ticket.toUpperCase())}(?![A-Z0-9])`)
  return pattern.test(text?.toUpperCase() ?? '')
}

const OPEN_REVIEW_STATES: ReadonlySet<string> = new Set(['open', 'draft'])

/** The ticket the calling pane's own worktree works on, from its link, else its branch or name. */
const ownTicketOf = (input: TicketCloseInput): string | null =>
  input.workItem?.identifier.toUpperCase() ??
  ticketInText(input.worktree?.branch) ??
  ticketInText(input.worktree?.displayName)

function openPrsOf(input: TicketCloseInput, ticket: string): TicketCloseBlocker[] {
  const byUrl = new Map<string, string>()
  // Why the caller's own worktree: a member's state is its worktree alone, with no fleet in it.
  const own = input.review
  if (own && OPEN_REVIEW_STATES.has(own.state) && ownTicketOf(input) === ticket) {
    byUrl.set(own.url, `PR #${own.number} is ${own.state}: ${own.url}`)
  }
  for (const agent of gameFleetMembersOf(input)) {
    const review = agent.review
    if (review && OPEN_REVIEW_STATES.has(review.state) && memberOfTicket(agent, ticket)) {
      byUrl.set(review.url, `PR #${review.number} is ${review.state}: ${review.url}`)
    }
  }
  // Why the project's lists too: a freed member's PR can still wait in the merge queue.
  for (const item of input.project?.reviews?.items ?? []) {
    if (textNamesTicket(item.title, ticket) && !byUrl.has(item.url)) {
      byUrl.set(item.url, `PR "${item.title}" is open: ${item.url}`)
    }
  }
  for (const entry of input.project?.queue?.entries ?? []) {
    if (textNamesTicket(entry.title, ticket) && !byUrl.has(entry.url)) {
      byUrl.set(entry.url, `PR "${entry.title}" is in the merge queue: ${entry.url}`)
    }
  }
  return [...byUrl.values()].map((text) => ({ kind: 'pr', text }))
}

// Why ticketInText: a reviewer's key (`CIN-12-review`) is live work on the same ticket.
const memberOfTicket = (agent: GameAgent, ticket: string): boolean =>
  ticketInText(ticketOfMember(agent)) === ticket

// Why judged as if closed: a merged member reads finished only once its ticket is, which is this move.
const asClosed = (agent: GameAgent): GameAgent =>
  agent.workItem ? { ...agent, workItem: { ...agent.workItem, statusGroup: 'done' } } : agent

function liveMembersOf(input: TicketCloseInput, ticket: string): TicketCloseBlocker[] {
  const live = gameFleetMembersOf(input)
    .filter((agent) => memberOfTicket(agent, ticket) && !isFinishedMember(asClosed(agent)))
    .map((agent): TicketCloseBlocker => {
      const name = agent.displayName ?? agent.terminalHandle ?? agent.paneKey
      return {
        kind: 'member',
        text: `member ${name} is ${agent.state} and has not finished`
      }
    })
  const queued = (input.queuedMembers ?? [])
    .filter((one) => one.ticket.toUpperCase() === ticket)
    .map(
      (one): TicketCloseBlocker => ({
        kind: 'member',
        text: `member ${one.name ?? one.ticket} is queued to start, waiting on ${one.waitingOn}`
      })
    )
  const self: TicketCloseBlocker[] =
    input.role === 'member' && ownTicketOf(input) === ticket
      ? [{ kind: 'member', text: `this session is ${ticket}'s member and is still running` }]
      : []
  return [...self, ...live, ...queued]
}

function pendingWaitsOf(input: TicketCloseInput, ticket: string): TicketCloseBlocker[] {
  const asks = (input.inboxes?.find((inbox) => inbox.key === 'lead')?.waiting ?? [])
    .filter((question) => question.from.toUpperCase() === ticket)
    .map(
      (question): TicketCloseBlocker => ({
        kind: 'wait',
        text: `its member waits on the lead's answer to "${question.subject}"`
      })
    )
  const owner = (input.ownerQuestions ?? [])
    .filter((question) => gameOwnerQuestionCoversTicket(question, ticket))
    .map(
      (question): TicketCloseBlocker => ({
        kind: 'wait',
        text: `owner question ${question.id} is not answered: ${question.question}`
      })
    )
  return [...asks, ...owner]
}

/** Every open PR, live member and pending wait the ticket still has. */
export function ticketCloseBlockersOf(
  input: TicketCloseInput,
  ticket: string
): TicketCloseBlocker[] {
  const upper = ticket.toUpperCase()
  return [
    ...openPrsOf(input, upper),
    ...liveMembersOf(input, upper),
    ...pendingWaitsOf(input, upper)
  ]
}

export function ticketCloseRefusalText(
  ticket: string,
  stateName: string,
  blockers: readonly TicketCloseBlocker[]
): string {
  return [
    `Orca will not move ${ticket} to ${stateName}: it still has open work.`,
    ...blockers.map((one) => `- ${one.text}`),
    'Finish or free that work first, or pass --force --reason "<why>" to close it anyway; the reason goes to the decision log.'
  ].join('\n')
}
