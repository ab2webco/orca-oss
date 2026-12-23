import type { RuntimeClient } from '../runtime-client'
import { RuntimeClientError } from '../runtime-client'
import { ticketOfMember } from '../../shared/orchestrator-game-fleet-verbs'
import { gameReviewUrlKeyOf } from '../../shared/orchestrator-game-review-gate'
import { reviewedTicketOf } from '../../shared/orchestrator-game-reviewer-key'
import { ticketsInText } from '../../shared/orchestrator-game-ticket-id'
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

const currentBranchOf = (member: GameAgent): string | undefined =>
  member.worktree?.branch.replace(/^refs\/heads\//, '') || undefined

const projectOf = (ticket: string): string => ticket.slice(0, ticket.lastIndexOf('-'))

/** The tickets of the member's project a text names; another project's like UTF-8 does not count. */
const projectTicketsIn = (text: string, ticket: string): string[] =>
  ticketsInText(text).filter((one) => projectOf(one) === projectOf(ticket))

/**
 * The tickets whose PR this is: the ones its head branch names, or its title's when the branch
 * names none (ORCA-1774). Why the branch first: titles cite older tickets, and a member may sit on
 * a branch another member left; the branch is where the PR's own ticket is.
 */
const ownerTicketsOf = (ticket: string, branch: string, title: string | undefined): string[] => {
  const named = projectTicketsIn(branch, ticket)
  return named.length > 0 ? named : projectTicketsIn(title ?? '', ticket)
}

/** Whether a PR's branch, or its title when the branch names no ticket, makes it another ticket's. */
const isOtherTicketsPr = (ticket: string, branch: string, title?: string): boolean => {
  const owners = ownerTicketsOf(ticket, branch, title)
  return owners.length > 0 && !owners.includes(ticket)
}

const isAuthorOf = (agent: GameAgent, target: GameReviewTarget): agent is GameReviewAuthor => {
  const ticket = reviewableTicketOf(agent)
  const review = agent.review
  if (!ticket || !review || (review.state !== 'open' && review.state !== 'draft')) {
    return false
  }
  // Why: a member can sit on a branch another member left; that PR is theirs (R1, R2).
  if (isOtherTicketsPr(ticket, currentBranchOf(agent) ?? '', review.title)) {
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

/** How long `game review` waits on one host to name a member's branches (ORCA-1774). */
export const GAME_MEMBER_BRANCHES_TIMEOUT_MS = 10_000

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
      // Why a short bound: a slow paired host only loses its member's left branches, not the answer.
      const response = await host.call<{ branches?: unknown }>(
        'game.memberBranches',
        { worktree: `id:${id}` },
        { timeoutMs: GAME_MEMBER_BRANCHES_TIMEOUT_MS }
      )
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

const repoSelectorOf = (worktreeId: string | undefined): string | null =>
  worktreeId ? `id:${getRepoIdFromWorktreeId(worktreeId)}` : null

/** The repo the member's PRs are in, as the lead's host names it; null when the state does not say. */
function repoOf(state: Pick<OrchestratorGameState, 'worktree'>, member: GameAgent): string | null {
  const remote = member.remote
  if (!remote) {
    return repoSelectorOf(member.worktree?.id)
  }
  // Why absent reads nothing: an older Orca does not say a --repo member's repo, and the lead's may hold a same-named branch.
  if (remote.repo === undefined) {
    return null
  }
  return remote.repo ?? repoSelectorOf(state.worktree?.id)
}

/**
 * Whether a PR from a branch the member left is its own: its branch, or its title when the branch
 * names no ticket, names the member's. Why evidence: a member may check out another member's PR
 * branch, so being in its reflog proves nothing (ORCA-1774 F1).
 */
const isOwnLeftPr = (ticket: string, branch: string, review: GameReview): boolean =>
  ownerTicketsOf(ticket, branch, review.title).includes(ticket)

/** The member's open PRs from the branches its worktree left, as authors of each. */
async function leftBranchAuthorsOf(
  state: Pick<OrchestratorGameState, 'worktree'>,
  member: GameAgent,
  reads: GameReviewBranchReads
): Promise<GameReviewAuthor[]> {
  const repo = repoOf(state, member)
  const worktree = member.worktree
  const ticket = reviewableTicketOf(member)
  if (!repo || !worktree || !ticket) {
    return []
  }
  const current = currentBranchOf(member)
  // Why settle: an older host has no game.memberBranches, and then only the current branch counts.
  const left = (await reads.branchesOf(member).catch(() => [])).filter(
    (branch) => branch !== current && !isOtherTicketsPr(ticket, branch)
  )
  // Why the current branch when the state has no review: that read can fail and leave none (F6).
  const branches = current && !member.review ? [current, ...left] : left
  const reviews = await Promise.all(
    branches.map((branch) => reads.reviewOf(repo, branch).catch(() => null))
  )
  return reviews.flatMap((review, index) => {
    const branch = branches[index]!
    return review && (branch === current || isOwnLeftPr(ticket, branch, review))
      ? [{ ...member, review, worktree: { ...worktree, branch } }]
      : []
  })
}

/**
 * The member whose open PR the target names, from its current branch or one it left: a member
 * opens each later PR from a new branch (ORCA-1774). A ticket with several open PRs is refused with
 * their list, so the lead names one; a PR on the branches of several members is refused with them.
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
  const found = new Map<string, GameReviewAuthor[]>()
  const add = (author: GameReviewAuthor) => {
    const key = gameReviewUrlKeyOf(author.review.url)
    const authors = found.get(key) ?? []
    if (!authors.some((one) => one.paneKey === author.paneKey)) {
      found.set(key, [...authors, author])
    }
  }
  state.agents.filter((agent) => isAuthorOf(agent, target)).forEach(add)
  const members = state.agents.filter((agent) => {
    const ticket = reviewableTicketOf(agent)
    return ticket !== null && (!byTicket || ticket === target.ticket)
  })
  // Why at once: each paired host's answer waits on its own bound, not on the others'.
  const left = await Promise.all(members.map((member) => leftBranchAuthorsOf(state, member, reads)))
  left
    .flat()
    .filter((author) => isAuthorOf(author, target))
    .forEach(add)
  const prs = [...found.values()]
  if (prs.length === 0) {
    throw noAuthor(target)
  }
  const shared = prs.find((authors) => authors.length > 1)
  if (shared) {
    const names = shared.map((one) => one.displayName).join(', ')
    throw new RuntimeClientError(
      'invalid_argument',
      `${shared[0]!.review.url} is on branches of ${shared.length} members (${names}); game review cannot tell whose PR it is.`
    )
  }
  if (prs.length > 1) {
    const list = prs.map(([one]) => `#${one!.review.number} ${one!.review.url}`).join(', ')
    throw new RuntimeClientError(
      'invalid_argument',
      `${targetText(target)} has ${prs.length} open PRs (${list}); name one, like game review ${prs[0]![0]!.review.number}.`
    )
  }
  return prs[0]![0]!
}
