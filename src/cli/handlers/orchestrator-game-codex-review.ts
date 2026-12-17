import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { parseGameLaunchFlags } from './orchestrator-game-launch-options'
import { formatGameLaunch } from './orchestrator-game-launch-result'
import { openHostRuntimeClient } from './orchestrator-game-host-client'
import { gameFleetReportOf } from '../../shared/orchestrator-game-fleet-verbs'
import { gameReviewHeadRefOf } from '../../shared/orchestrator-game-review-brief'
import { GAME_RISK_AREAS, gameRiskAreasOf } from '../../shared/orchestrator-game-risk-areas'
import { gameReviewerKeyOf } from '../../shared/orchestrator-game-reviewer-key'
import type { GameLaunchFlags } from './orchestrator-game-launch-options'
import type { RuntimeAccountsSnapshot } from '../../shared/managed-account-list-entries'
import type { HostCapabilitiesReader } from './orchestrator-game-review-host'
import { gameReviewerPlacementOf } from './orchestrator-game-review-host'
import {
  gameCodexReviewerPlacementOf,
  type HostAccountsReader
} from './orchestrator-game-codex-review-host'
import { readGamePrFiles, type GamePrFilesReader } from './orchestrator-game-pr-files'
import { postGameTicketNote } from './orchestrator-game-ticket-note'
import { readGameHostStartBlocks } from './orchestrator-game-board-call'
import {
  branchOf,
  gameReviewHandlers,
  hostCapabilities,
  launchGameReviewer,
  readGameReviewSubject,
  refuseBusyReviewer,
  type GameReviewArgs,
  type GameReviewSubject
} from './orchestrator-game-review'

/** What `game review --codex` reads from outside this Orca; tests stand in for each (ORCA-1600). */
export type GameCodexReviewDeps = {
  capabilitiesOf: HostCapabilitiesReader
  accountsOf: HostAccountsReader
  prFilesOf: GamePrFilesReader
  now: () => number
}

const reasonOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim()

/** The risky areas the PR touches; refuses one outside them unless --any-pr, which reads nothing, or `auto`, which returns none. */
async function riskAreasOf(
  ctx: GameReviewArgs,
  subject: GameReviewSubject,
  deps: GameCodexReviewDeps,
  auto: boolean
) {
  if (ctx.flags.get('any-pr') === true) {
    return []
  }
  const { review } = subject
  const ref = gameReviewHeadRefOf(review, branchOf(subject.author))
  const files = await deps
    .prFilesOf({ cwd: ctx.cwd, ref, headSha: review.headSha })
    .catch((error: unknown) => {
      throw new RuntimeClientError(
        'invalid_argument',
        `Orca could not read the files of PR #${review.number} here (${reasonOf(error)}); pass --any-pr to review it anyway.`
      )
    })
  const areas = gameRiskAreasOf(files)
  if (areas.length === 0 && !auto) {
    throw new RuntimeClientError(
      'invalid_argument',
      `PR #${review.number} touches none of the risky areas a Codex review is for (${GAME_RISK_AREAS.join(', ')}); pass --any-pr to review it anyway.`
    )
  }
  return areas
}

/**
 * With no Codex host, a same-provider reviewer judges the PR blind under the same F-numbered
 * triage, so a team with one provider still gets an independent review (ORCA-1600).
 */
async function startSingleProviderReview(
  ctx: GameReviewArgs,
  codexSubject: GameReviewSubject,
  typed: GameLaunchFlags,
  areas: readonly string[],
  why: string,
  deps: GameCodexReviewDeps
) {
  const { state, author, review, ticket } = codexSubject
  const subject = { ...codexSubject, key: gameReviewerKeyOf(ticket) }
  refuseBusyReviewer(state, subject.key)
  const placement = await gameReviewerPlacementOf({
    state,
    hosts: gameFleetReportOf(state).hosts ?? [],
    author,
    key: subject.key,
    on: undefined,
    repo: null,
    account: undefined,
    capabilitiesOf: deps.capabilitiesOf,
    startBlocks: await readGameHostStartBlocks(ctx.client)
  })
  const { agent: _codex, ...rest } = typed
  const started = await launchGameReviewer({
    ctx,
    subject,
    placement,
    // Why auto: Orca's own selection could land on the author's account.
    overrides: { ...rest, account: 'auto' },
    label: 'Single-provider review',
    second: { provider: 'the same provider', areas, single: true },
    ...(author.account ? { authorAccount: author.account } : {})
  })
  const text = `Codex review of PR #${review.number} at ${review.headSha.slice(0, 10)} ran single-provider: ${why}. A same-provider reviewer (${subject.key}) judges it blind instead, with the same F-numbered findings and triage; the PR is held only by what it reports.`
  const note = await postGameTicketNote(ctx, state, ticket, text)
  return { kind: 'single' as const, areas, note, why, ...started }
}

/**
 * Starts a Codex reviewer on a paired host, or a single-provider blind one when none can with the
 * reason recorded on the ticket; with `auto` (secondReview, ORCA-1615) a PR outside the risky areas starts nothing.
 */
export async function startGameCodexReview(
  ctx: GameReviewArgs,
  deps: GameCodexReviewDeps,
  auto = false
) {
  const typed = parseGameLaunchFlags(ctx.flags)
  if ((typed.agent ?? 'codex') !== 'codex' || ctx.flags.has('on')) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--codex runs codex on a paired host it picks itself; leave --agent and --on out.'
    )
  }
  const subject = await readGameReviewSubject(ctx, 'codex')
  const { state, author } = subject
  const areas = await riskAreasOf(ctx, subject, deps, auto)
  if (areas.length === 0 && auto) {
    return { kind: 'unrisky' as const }
  }
  const placement = await gameCodexReviewerPlacementOf({
    state,
    hosts: gameFleetReportOf(state).hosts ?? [],
    author,
    key: subject.key,
    account: typed.account,
    accountsOf: deps.accountsOf,
    capabilitiesOf: deps.capabilitiesOf,
    now: deps.now(),
    startBlocks: await readGameHostStartBlocks(ctx.client)
  })
  if (placement.kind === 'none') {
    return startSingleProviderReview(ctx, subject, typed, areas, placement.why, deps)
  }
  const started = await launchGameReviewer({
    ctx,
    subject,
    placement,
    overrides: { ...typed, agent: 'codex', account: placement.account },
    label: 'Codex review',
    second: { provider: 'Codex', areas },
    ...(author.account?.provider === 'codex' ? { authorAccount: author.account } : {})
  })
  return { kind: 'started' as const, areas, ...started }
}

async function runGameCodexReview(
  { flags, client, cwd, json }: Parameters<CommandHandler>[0],
  deps: GameCodexReviewDeps
): Promise<void> {
  const out = await startGameCodexReview({ flags, client, cwd }, deps)
  if (out.kind === 'unrisky') {
    return
  }
  if (out.kind === 'single') {
    const { response, launched, reviewed, ticket, account, areas, note, why } = out
    const recorded = note.posted
      ? `Noted on ${ticket}.`
      : `Not noted on ${ticket} (${note.reason}); note it there yourself.`
    printResult(
      { ...response, result: { ...launched, review: { ...reviewed, areas, single: why } } },
      json,
      (result) =>
        `${formatGameLaunch(result)}\nNo Codex review (${why}): a same-provider reviewer is judging PR #${reviewed.number} at ${reviewed.headSha} for ${ticket} blind ${reviewed.where}${account}; gate ${reviewed.gate}. ${recorded}`
    )
    return
  }
  const { response, launched, reviewed, ticket, account, areas } = out
  printResult(
    { ...response, result: { ...launched, review: { ...reviewed, areas } } },
    json,
    (result) =>
      `${formatGameLaunch(result)}\nCodex is reviewing PR #${reviewed.number} at ${reviewed.headSha} for ${ticket} ${reviewed.where}${account}; gate ${reviewed.gate}.`
  )
}

const hostAccounts: HostAccountsReader = async (host) =>
  (await (await openHostRuntimeClient(host)).call<RuntimeAccountsSnapshot>('accounts.snapshot'))
    .result

/** What `game review --codex` and secondReview read in a real run. */
export const gameCodexReviewDepsOf = (
  capabilitiesOf: HostCapabilitiesReader = hostCapabilities,
  codex: Partial<Omit<GameCodexReviewDeps, 'capabilitiesOf'>> = {}
): GameCodexReviewDeps => ({
  capabilitiesOf,
  accountsOf: codex.accountsOf ?? hostAccounts,
  prFilesOf: codex.prFilesOf ?? readGamePrFiles,
  now: codex.now ?? Date.now
})

/** `game review`, which hands --codex to the second-provider reviewer; tests stand in for what it reads. */
export function gameReviewWithCodexHandlers(
  capabilitiesOf: HostCapabilitiesReader = hostCapabilities,
  codex: Partial<Omit<GameCodexReviewDeps, 'capabilitiesOf'>> = {}
): Record<string, CommandHandler> {
  const deps = gameCodexReviewDepsOf(capabilitiesOf, codex)
  const review = gameReviewHandlers(capabilitiesOf)['game review']!
  return {
    'game review': (ctx) =>
      ctx.flags.get('codex') === true ? runGameCodexReview(ctx, deps) : review(ctx)
  }
}

export const ORCHESTRATOR_GAME_REVIEW_WITH_CODEX_HANDLERS = gameReviewWithCodexHandlers()
