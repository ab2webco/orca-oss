import type { RuntimeClient } from '../runtime-client'
import { RuntimeClientError } from '../runtime-client'
import { ticketOfMember } from '../../shared/orchestrator-game-fleet-verbs'
import { gameReviewUrlKeyOf } from '../../shared/orchestrator-game-review-gate'
import { reviewedTicketOf } from '../../shared/orchestrator-game-reviewer-key'
import {
  gameReviewOf,
  type GameAgent,
  type GameReview,
  type OrchestratorGameState
} from '../../shared/orchestrator-game-state'
import type { HostedReviewInfo } from '../../shared/hosted-review'
import { getRepoIdFromWorktreeId } from '../../shared/worktree/id'
import { openHostRuntimeClient } from './orchestrator-game-host-client'

export type GameReviewTarget = { ticket: string } | { number: number } | { url: string }

/** The PR a reviewer reviews: its author's ticket, its number, or its URL. */
export function gameReviewTargetOf(raw: string | boolean | undefined): GameReviewTarget {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (/^#?\d+$/.test(text)) {
    return { number: Number(text.replace('#', '')) }
  }
  if (/^https?:\/\//i.test(text)) {
    return { url: text }
  }
  // Why the length: its reviewer key, 7 characters longer, must stay within a member key's 40.
  if (text.length <= 33 && /^[A-Z][A-Z0-9_]*-\d+$/i.test(text)) {
    return { ticket: text.toUpperCase() }
  }
  throw new RuntimeClientError(
    'invalid_argument',
    'Name the PR to review by its ticket (CIN-12), its number (1563) or its URL.'
  )
}

const targetText = (one: GameReviewTarget): string =>
  'ticket' in one ? one.ticket : 'number' in one ? `PR #${one.number}` : one.url

export type GameReviewAuthor = GameAgent & { review: NonNullable<GameAgent['review']> }

// Why a ticket is required: the reviewer's key is made from it, whatever the target named.
const reviewableTicketOf = (agent: GameAgent): string | null => {
  const ticket = ticketOfMember(agent)
  return agent.isMember && !agent.isLeader && ticket && !reviewedTicketOf(ticket) ? ticket : null
}

const isAuthorOf = (agent: GameAgent, target: GameReviewTarget): agent is GameReviewAuthor => {
  const ticket = reviewableTicketOf(agent)
  const review = agent.review
  if (!ticket || !review || (review.state !== 'open' && review.state !== 'draft')) {
    return false
  }
  return 'ticket' in target
    ? ticket === target.ticket
    : 'number' in target
      ? review.number === target.number
      : gameReviewUrlKeyOf(review.url) === gameReviewUrlKeyOf(target.url)
}

const noAuthor = (target: GameReviewTarget) =>
  new RuntimeClientError(
    'invalid_argument',
    `No member of this lead has an open PR for ${targetText(target)}; game review reviews a member's open PR.`
  )

/** The lead's member whose current branch's open PR the target names; never a reviewer, never a PR no member holds. */
export function gameReviewAuthorOf(
  state: Pick<OrchestratorGameState, 'agents'>,
  target: GameReviewTarget
): GameReviewAuthor {
  const authors = state.agents.filter((agent) => isAuthorOf(agent, target))
  const prs = new Set(authors.map((agent) => gameReviewUrlKeyOf(agent.review.url)))
  if (authors.length === 0) {
    throw noAuthor(target)
  }
  if (prs.size > 1) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${targetText(target)} matches ${prs.size} open PRs (${authors.map((one) => one.review.url).join(', ')}); name one by its URL.`
    )
  }
  return authors[0]!
}

/** How `game review` reads the PRs a member opened from branches it has since left (ORCA-1774). */
export type GameReviewBranchReads = {
  /** The branches the member's worktree was on, newest first; rejects when its host cannot tell. */
  branchesOf: (member: GameAgent) => Promise<string[]>
  /** The PR whose head is this branch of this repo, or null. */
  reviewOf: (repo: string, branch: string) => Promise<GameReview | null>
}

const stringsOf = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((one): one is string => typeof one === 'string') : []

/** Asks the member's own host for its branches, and the lead's host for each branch's PR. */
export function gameReviewBranchReadsOf(
  client: RuntimeClient,
  openHost: (host: string) => Promise<RuntimeClient> = openHostRuntimeClient
): GameReviewBranchReads {
  return {
    branchesOf: async (member) => {
      const id = member.worktree?.id
      if (!id) {
        return []
      }
      const remote = member.remote
      const host = remote ? await openHost(remote.environmentId ?? remote.host) : client
      const response = await host.call<{ branches?: unknown }>('game.memberBranches', {
        worktree: `id:${id}`
      })
      return stringsOf(response.result?.branches)
    },
    reviewOf: async (repo, branch) => {
      const response = await client.call<HostedReviewInfo | null>('hostedReview.forBranch', {
        repo,
        branch
      })
      return gameReviewOf(response.result ?? null)
    }
  }
}

// Why the lead's repo for a paired host's member: its review is read there too, by branch.
function repoOf(state: Pick<OrchestratorGameState, 'worktree'>, member: GameAgent): string | null {
  const id = member.remote ? state.worktree?.id : member.worktree?.id
  return id ? `id:${getRepoIdFromWorktreeId(id)}` : null
}

const currentBranchOf = (member: GameAgent): string | undefined =>
  member.worktree?.branch.replace(/^refs\/heads\//, '') || undefined

/** The member's open PRs from the branches its worktree left, as authors of each. */
async function leftBranchAuthorsOf(
  state: Pick<OrchestratorGameState, 'worktree'>,
  member: GameAgent,
  reads: GameReviewBranchReads
): Promise<GameReviewAuthor[]> {
  const repo = repoOf(state, member)
  const worktree = member.worktree
  if (!repo || !worktree) {
    return []
  }
  const current = currentBranchOf(member)
  // Why settle: an older host has no game.memberBranches, and then only the current branch counts.
  const branches = (await reads.branchesOf(member).catch(() => [])).filter(
    (branch) => branch !== current
  )
  const reviews = await Promise.all(
    branches.map((branch) => reads.reviewOf(repo, branch).catch(() => null))
  )
  return reviews.flatMap((review, index) =>
    review ? [{ ...member, review, worktree: { ...worktree, branch: branches[index]! } }] : []
  )
}

/**
 * The member whose open PR the target names, from its current branch or one it left: a member
 * opens each later PR from a new branch (ORCA-1774). A ticket with several open PRs is refused with
 * their list, so the lead names one.
 */
export async function findGameReviewAuthor(
  state: Pick<OrchestratorGameState, 'agents' | 'worktree'>,
  target: GameReviewTarget,
  reads: GameReviewBranchReads
): Promise<GameReviewAuthor> {
  const byTicket = 'ticket' in target
  if (!byTicket && state.agents.some((agent) => isAuthorOf(agent, target))) {
    return gameReviewAuthorOf(state, target)
  }
  const found = new Map<string, GameReviewAuthor>()
  for (const author of state.agents.filter((agent) => isAuthorOf(agent, target))) {
    found.set(gameReviewUrlKeyOf(author.review.url), author)
  }
  const members = state.agents.filter((agent) => {
    const ticket = reviewableTicketOf(agent)
    return ticket !== null && (!byTicket || ticket === target.ticket)
  })
  for (const member of members) {
    for (const author of await leftBranchAuthorsOf(state, member, reads)) {
      if (!isAuthorOf(author, target)) {
        continue
      }
      if (!byTicket) {
        return author
      }
      const key = gameReviewUrlKeyOf(author.review.url)
      found.set(key, found.get(key) ?? author)
    }
  }
  const authors = [...found.values()]
  if (authors.length === 0) {
    throw noAuthor(target)
  }
  if (authors.length > 1) {
    const list = authors.map((one) => `#${one.review.number} ${one.review.url}`).join(', ')
    throw new RuntimeClientError(
      'invalid_argument',
      `${targetText(target)} has ${authors.length} open PRs (${list}); name one, like game review ${authors[0]!.review.number}.`
    )
  }
  return authors[0]!
}
