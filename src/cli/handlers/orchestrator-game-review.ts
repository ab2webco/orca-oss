import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { launchGameMember, readCallerGameState } from './orchestrator-game-launch'
import {
  parseGameLaunchFlags,
  type GameLaunchFlags,
  type GameRemotePlacement
} from './orchestrator-game-launch-options'
import { assertLaunchUnderway, formatGameLaunch } from './orchestrator-game-launch-result'
import {
  launchBusyRefusalOf,
  refuseStartBlockedHost,
  refuseUnlessPast
} from './orchestrator-game-launch-gates'
import { readGameHostStartBlocks } from './orchestrator-game-board-call'
import { refuseWhileStopped } from './orchestrator-game-hold'
import { gamePausedRefusalOf } from './orchestrator-game-paused-refusal'
import { formatSetupQueue, runtimeCapabilitiesOf } from './orchestrator-game-setup-queue'
import { gameFleetReportOf, ticketOfMember } from '../../shared/orchestrator-game-fleet-verbs'
import { gameHostRefusalOf } from '../../shared/orchestrator-game-host-load'
import { gameReviewUrlKeyOf } from '../../shared/orchestrator-game-review-gate'
import {
  renderGameReviewBrief,
  type GameReviewBriefInput
} from '../../shared/orchestrator-game-review-brief'
import {
  gameReviewerKeyOf,
  reviewedTicketOf,
  type GameReviewerKind
} from '../../shared/orchestrator-game-reviewer-key'
import type { GameAgent, OrchestratorGameState } from '../../shared/orchestrator-game-state'
import { getRepoIdFromWorktreeId } from '../../shared/worktree/id'
import { openHostRuntimeClient } from './orchestrator-game-host-client'
import {
  gameReviewerPlacementOf,
  type HostCapabilitiesReader
} from './orchestrator-game-review-host'

type GameReviewTarget = { ticket: string } | { number: number } | { url: string }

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

type GameReviewAuthor = GameAgent & { review: NonNullable<GameAgent['review']> }

// Why a ticket is required: the reviewer's key is made from it, whatever the target named.
const isAuthorOf = (agent: GameAgent, target: GameReviewTarget): agent is GameReviewAuthor => {
  const ticket = ticketOfMember(agent)
  const review = agent.review
  if (!agent.isMember || agent.isLeader || !ticket || reviewedTicketOf(ticket) || !review) {
    return false
  }
  if (review.state !== 'open' && review.state !== 'draft') {
    return false
  }
  return 'ticket' in target
    ? ticket === target.ticket
    : 'number' in target
      ? review.number === target.number
      : gameReviewUrlKeyOf(review.url) === gameReviewUrlKeyOf(target.url)
}

/** The lead's member whose open PR the target names; never a reviewer, never a PR no member holds. */
export function gameReviewAuthorOf(
  state: Pick<OrchestratorGameState, 'agents'>,
  target: GameReviewTarget
): GameReviewAuthor {
  const authors = state.agents.filter((agent) => isAuthorOf(agent, target))
  const prs = new Set(authors.map((agent) => gameReviewUrlKeyOf(agent.review.url)))
  if (authors.length === 0) {
    throw new RuntimeClientError(
      'invalid_argument',
      `No member of this lead has an open PR for ${targetText(target)}; game review reviews a member's open PR.`
    )
  }
  if (prs.size > 1) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${targetText(target)} matches ${prs.size} open PRs (${authors.map((one) => one.review.url).join(', ')}); name one by its URL.`
    )
  }
  return authors[0]!
}

export function refuseBusyReviewer(state: OrchestratorGameState, key: string): void {
  refuseWhileStopped(state, key)
  const live = state.agents.find((agent) => ticketOfMember(agent) === key)
  if (live) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${key} is already running (${live.displayName ?? live.paneKey}); read its report, or game stop ${key} before starting another.`
    )
  }
  const paused = state.pausedMembers?.find((one) => one.ticket === key)
  if (paused) {
    throw new RuntimeClientError('invalid_argument', gamePausedRefusalOf(paused))
  }
  const queued = state.queuedMembers?.find((one) => one.ticket === key)
  if (queued) {
    throw new RuntimeClientError('invalid_argument', `${key} is ${formatSetupQueue(queued)}.`)
  }
}

// Why the author's repo: a member launched with --repo works in another repo than the lead's.
function authorRepoOf(state: OrchestratorGameState, author: GameAgent): string | null {
  const id = author.remote ? undefined : author.worktree?.id
  const repo = id ? getRepoIdFromWorktreeId(id) : null
  const lead = state.worktree ? getRepoIdFromWorktreeId(state.worktree.id) : null
  return repo && repo !== lead ? `id:${repo}` : null
}

const flagText = (flags: Map<string, string | boolean>, name: string): string | undefined => {
  const raw = flags.get(name)
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : undefined
}

export const hostCapabilities: HostCapabilitiesReader = async (host) =>
  runtimeCapabilitiesOf(await openHostRuntimeClient(host))

export const branchOf = (author: GameAgent): string | undefined =>
  author.worktree?.branch.replace(/^refs\/heads\//, '') || undefined

/** `capabilitiesOf` stands in for a paired host's status.get in tests. */
export function gameReviewHandlers(
  capabilitiesOf: HostCapabilitiesReader = hostCapabilities
): Record<string, CommandHandler> {
  return { 'game review': (ctx) => runGameReview(ctx, capabilitiesOf) }
}

export type GameReviewArgs = Pick<Parameters<CommandHandler>[0], 'flags' | 'client' | 'cwd'>

async function runGameReview(
  { flags, client, cwd, json }: Parameters<CommandHandler>[0],
  capabilitiesOf: HostCapabilitiesReader
): Promise<void> {
  const { response, launched, reviewed, ticket, account } = await startGameReview(
    { flags, client, cwd },
    capabilitiesOf
  )
  printResult(
    { ...response, result: { ...launched, review: reviewed } },
    json,
    (result) =>
      `${formatGameLaunch(result)}\nReviewing PR #${reviewed.number} at ${reviewed.headSha} for ${ticket} ${reviewed.where}${account}; gate ${reviewed.gate}.`
  )
}

/** The PR a reviewer of this kind reviews, its author and its head; refuses a busy reviewer key. */
export async function readGameReviewSubject(
  { flags, client }: Pick<GameReviewArgs, 'flags' | 'client'>,
  kind: GameReviewerKind = 'review'
) {
  const target = gameReviewTargetOf(flags.get('target'))
  const response = await readCallerGameState(client)
  const state = response.result
  const author = gameReviewAuthorOf(state, target)
  const ticket = ticketOfMember(author) as string
  const key = gameReviewerKeyOf(ticket, kind)
  const { review } = author
  if (!review.headSha) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Orca has not read the head of PR #${review.number} yet, so a verdict could not be matched to it; try again in a minute.`
    )
  }
  refuseBusyReviewer(state, key)
  return { response, state, author, ticket, key, review: { ...review, headSha: review.headSha } }
}

export type GameReviewSubject = Awaited<ReturnType<typeof readGameReviewSubject>>

/** Starts the reviewer `game review` names, for the verb and for autoReview's watch (ORCA-1520); prints nothing. */
export async function startGameReview(
  ctx: GameReviewArgs,
  capabilitiesOf: HostCapabilitiesReader = hostCapabilities
) {
  const subject = await readGameReviewSubject(ctx)
  const { state, author, key } = subject
  const typed = parseGameLaunchFlags(ctx.flags)
  const placement = await gameReviewerPlacementOf({
    state,
    hosts: gameFleetReportOf(state).hosts ?? [],
    author,
    key,
    on: flagText(ctx.flags, 'on'),
    repo: flagText(ctx.flags, 'repo') ?? null,
    account: typed.account,
    capabilitiesOf,
    startBlocks: await readGameHostStartBlocks(ctx.client)
  })
  return launchGameReviewer({
    ctx,
    subject,
    placement,
    // Why auto by default: Orca's own selection could land on the author's account.
    overrides: { ...typed, account: typed.account ?? 'auto' },
    ...(author.account ? { authorAccount: author.account } : {})
  })
}

/** Starts a placed reviewer under game launch's host gates, and opens its running gate. */
export async function launchGameReviewer(args: {
  ctx: GameReviewArgs
  subject: GameReviewSubject
  placement: { remote: GameRemotePlacement | null; why: string }
  overrides: GameLaunchFlags
  label?: string
  second?: GameReviewBriefInput['second']
  authorAccount?: { id: string; email: string }
}) {
  const { flags, client, cwd } = args.ctx
  const { response, state, author, ticket, key, review } = args.subject
  const { placement } = args
  const fleet = gameFleetReportOf(state)
  const on = placement.remote?.on ?? null
  const refusal = gameHostRefusalOf(fleet.hosts ?? [], fleet, on, key)
  if (refusal) {
    throw new RuntimeClientError('cap_reached', refusal)
  }
  refuseUnlessPast(flags, launchBusyRefusalOf(state, fleet.hosts, on, key), {
    flag: 'past-busy',
    label: 'Starting a reviewer on a busy host'
  })
  await refuseStartBlockedHost(flags, client, fleet.hosts, on, key)
  const branch = branchOf(author)
  const item = state.project?.todo?.items.find((one) => one.id.toUpperCase() === ticket)
  const launched = await launchGameMember({
    client,
    state,
    ticket: key,
    repo: placement.remote?.repo ?? authorRepoOf(state, author),
    remote: placement.remote,
    flags,
    cwd,
    overrides: { ...args.overrides, kind: 'review', playbook: 'review' },
    review: {
      ticket,
      brief: renderGameReviewBrief({
        ticket,
        ticketUrl: item?.url ?? author.workItem?.url,
        review,
        branch,
        ...(args.second ? { second: args.second } : {})
      }),
      ...(args.label ? { label: args.label } : {}),
      ...(branch ? { baseBranch: `origin/${branch}` } : {}),
      ...(args.authorAccount ? { authorAccount: args.authorAccount } : {})
    }
  })
  assertLaunchUnderway(launched)
  const { url, number, headSha } = review
  const dispatchId = launched.dispatchId
  // Why no failure: the verdict still records on its own; only the early running gate is lost.
  const started = dispatchId
    ? await client
        .call('game.reviewStarted', {
          url,
          headSha,
          dispatchId,
          ...(args.second
            ? { reviewer: args.second.single ? ('single' as const) : ('codex' as const) }
            : {})
        })
        .then(Boolean, () => false)
    : false
  const reviewed = {
    url,
    number,
    headSha,
    gate: started ? 'running' : 'unrecorded',
    where: placement.why
  }
  const account = launched.account ? `, as ${launched.account}` : ''
  return { response, launched, reviewed, ticket, key, account }
}
