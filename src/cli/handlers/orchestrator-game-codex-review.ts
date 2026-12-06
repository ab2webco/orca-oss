import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { parseGameLaunchFlags } from './orchestrator-game-launch-options'
import { formatGameLaunch } from './orchestrator-game-launch-result'
import { openHostRuntimeClient } from './orchestrator-game-host-client'
import { gameFleetReportOf } from '../../shared/orchestrator-game-fleet-verbs'
import { gameReviewHeadRefOf } from '../../shared/orchestrator-game-review-brief'
import { GAME_RISK_AREAS, gameRiskAreasOf } from '../../shared/orchestrator-game-risk-areas'
import type { RuntimeAccountsSnapshot } from '../../shared/managed-account-list-entries'
import type { HostCapabilitiesReader } from './orchestrator-game-review-host'
import {
  gameCodexReviewerPlacementOf,
  type HostAccountsReader
} from './orchestrator-game-codex-review-host'
import { readGamePrFiles, type GamePrFilesReader } from './orchestrator-game-pr-files'
import { postGameTicketNote } from './orchestrator-game-ticket-note'
import {
  branchOf,
  gameReviewHandlers,
  hostCapabilities,
  launchGameReviewer,
  readGameReviewSubject,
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

/** The risky areas the PR touches; refuses one outside them unless --any-pr, which reads nothing. */
async function riskAreasOf(
  ctx: GameReviewArgs,
  subject: GameReviewSubject,
  deps: GameCodexReviewDeps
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
  if (areas.length === 0) {
    throw new RuntimeClientError(
      'invalid_argument',
      `PR #${review.number} touches none of the risky areas a Codex review is for (${GAME_RISK_AREAS.join(', ')}); pass --any-pr to review it anyway.`
    )
  }
  return areas
}

/** Starts a Codex reviewer on a paired host, or fails open with the reason recorded on the ticket. */
export async function startGameCodexReview(ctx: GameReviewArgs, deps: GameCodexReviewDeps) {
  const typed = parseGameLaunchFlags(ctx.flags)
  if ((typed.agent ?? 'codex') !== 'codex' || ctx.flags.has('on')) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--codex runs codex on a paired host it picks itself; leave --agent and --on out.'
    )
  }
  const subject = await readGameReviewSubject(ctx, 'codex')
  const { state, author, review, ticket } = subject
  const areas = await riskAreasOf(ctx, subject, deps)
  const placement = await gameCodexReviewerPlacementOf({
    state,
    hosts: gameFleetReportOf(state).hosts ?? [],
    author,
    key: subject.key,
    account: typed.account,
    accountsOf: deps.accountsOf,
    capabilitiesOf: deps.capabilitiesOf,
    now: deps.now()
  })
  if (placement.kind === 'none') {
    const { url, number, headSha } = review
    const text = `Codex review of PR #${number} at ${headSha.slice(0, 10)} skipped, failing open: ${placement.why}. The PR is not held for it; run orca game review ${ticket} --codex again once a paired host has a Codex account with quota.`
    const note = await postGameTicketNote(ctx, state, ticket, text)
    return {
      kind: 'skipped' as const,
      subject,
      skipped: { url, number, headSha, reason: placement.why },
      note
    }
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
  if (out.kind === 'skipped') {
    const { skipped, note, subject } = out
    const recorded = note.posted
      ? `Recorded on ${subject.ticket}.`
      : `Not recorded on ${subject.ticket} (${note.reason}); record it there yourself.`
    printResult(
      { ...subject.response, result: { skipped, recorded: note.posted } },
      json,
      () =>
        `Codex review of PR #${skipped.number} at ${skipped.headSha} for ${subject.ticket} skipped, failing open: ${skipped.reason}. ${recorded}`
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

/** `game review`, which hands --codex to the second-provider reviewer; tests stand in for what it reads. */
export function gameReviewWithCodexHandlers(
  capabilitiesOf: HostCapabilitiesReader = hostCapabilities,
  codex: Partial<Omit<GameCodexReviewDeps, 'capabilitiesOf'>> = {}
): Record<string, CommandHandler> {
  const deps: GameCodexReviewDeps = {
    capabilitiesOf,
    accountsOf: codex.accountsOf ?? hostAccounts,
    prFilesOf: codex.prFilesOf ?? readGamePrFiles,
    now: codex.now ?? Date.now
  }
  const review = gameReviewHandlers(capabilitiesOf)['game review']!
  return {
    'game review': (ctx) =>
      ctx.flags.get('codex') === true ? runGameCodexReview(ctx, deps) : review(ctx)
  }
}

export const ORCHESTRATOR_GAME_REVIEW_WITH_CODEX_HANDLERS = gameReviewWithCodexHandlers()
