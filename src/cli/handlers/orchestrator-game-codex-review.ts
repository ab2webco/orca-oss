import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { parseGameLaunchFlags } from './orchestrator-game-launch-options'
import { formatGameLaunch } from './orchestrator-game-launch-result'
import { openHostRuntimeClient } from './orchestrator-game-host-client'
import { gameFleetReportOf } from '../../shared/orchestrator-game-fleet-verbs'
import type { RuntimeAccountsSnapshot } from '../../shared/managed-account-list-entries'
import type { HostCapabilitiesReader } from './orchestrator-game-review-host'
import {
  gameCodexReviewerPlacementOf,
  type HostAccountsReader
} from './orchestrator-game-codex-review-host'
import {
  gameReviewHandlers,
  hostCapabilities,
  launchGameReviewer,
  readGameReviewSubject,
  type GameReviewArgs
} from './orchestrator-game-review'

/** What `game review --codex` reads from outside this Orca; tests stand in for each (ORCA-1600). */
export type GameCodexReviewDeps = {
  capabilitiesOf: HostCapabilitiesReader
  accountsOf: HostAccountsReader
  now: () => number
}

/** Starts a Codex reviewer on a paired host, or fails open and says why. */
export async function startGameCodexReview(ctx: GameReviewArgs, deps: GameCodexReviewDeps) {
  const typed = parseGameLaunchFlags(ctx.flags)
  if ((typed.agent ?? 'codex') !== 'codex' || ctx.flags.has('on')) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--codex runs codex on a paired host it picks itself; leave --agent and --on out.'
    )
  }
  const subject = await readGameReviewSubject(ctx, 'codex')
  const { state, author, review } = subject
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
    return {
      kind: 'skipped' as const,
      subject,
      skipped: { url, number, headSha, reason: placement.why }
    }
  }
  const started = await launchGameReviewer({
    ctx,
    subject,
    placement,
    overrides: { ...typed, agent: 'codex', account: placement.account },
    label: 'Codex review',
    second: { provider: 'Codex', areas: [] },
    ...(author.account?.provider === 'codex' ? { authorAccount: author.account } : {})
  })
  return { kind: 'started' as const, ...started }
}

async function runGameCodexReview(
  { flags, client, cwd, json }: Parameters<CommandHandler>[0],
  deps: GameCodexReviewDeps
): Promise<void> {
  const out = await startGameCodexReview({ flags, client, cwd }, deps)
  if (out.kind === 'skipped') {
    const { skipped, subject } = out
    printResult(
      { ...subject.response, result: { skipped } },
      json,
      () =>
        `Codex review of PR #${skipped.number} at ${skipped.headSha} for ${subject.ticket} skipped, failing open: ${skipped.reason}. The PR is not held for it; record this on ${subject.ticket}, and run it again once a paired host has a Codex account with quota.`
    )
    return
  }
  const { response, launched, reviewed, ticket, account } = out
  printResult(
    { ...response, result: { ...launched, review: reviewed } },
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
    now: codex.now ?? Date.now
  }
  const review = gameReviewHandlers(capabilitiesOf)['game review']!
  return {
    'game review': (ctx) =>
      ctx.flags.get('codex') === true ? runGameCodexReview(ctx, deps) : review(ctx)
  }
}

export const ORCHESTRATOR_GAME_REVIEW_WITH_CODEX_HANDLERS = gameReviewWithCodexHandlers()
