import { RuntimeClientError } from '../runtime-client'
import { gameHostBusyRefusalOf } from '../../shared/orchestrator-game-host-capacity'
import type { GameHostLoad } from '../../shared/orchestrator-game-host-load'
import {
  gameHostStartBlockSkipOf,
  type GameHostStartBlock
} from '../../shared/orchestrator-game-host-start-block'
import type { GameAgent, OrchestratorGameState } from '../../shared/orchestrator-game-state'
import {
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_EXCLUDED_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_DONE_REVIEW_RUNTIME_CAPABILITY
} from '../../shared/protocol-version'
import type { GameRemotePlacement } from './orchestrator-game-launch-options'

/** Where a reviewer starts, and the line that says why. */
export type GameReviewerPlacement = { remote: GameRemotePlacement | null; why: string }

/** A paired host's runtime capabilities; rejects when it does not answer. */
export type HostCapabilitiesReader = (host: string) => Promise<readonly string[]>

type Args = {
  state: OrchestratorGameState
  hosts: readonly GameHostLoad[]
  author: GameAgent
  key: string
  on: string | undefined
  repo: string | null
  account: string | undefined
  capabilitiesOf: HostCapabilitiesReader
  /** Hosts whose last member start stopped at agent startup, which a reviewer skips (ORCA-1798). */
  startBlocks?: ReadonlyMap<string, GameHostStartBlock>
}

/** What a paired host lacks to run this reviewer, or null when it can. */
async function hostGapOf(args: Args, host: string): Promise<string | null> {
  const capabilities = await args.capabilitiesOf(host).catch(() => [] as readonly string[])
  // Why: an older host's strict worker_done refuses the verdict, so the gate would never record it.
  if (!capabilities.includes(ORCHESTRATION_WORKER_DONE_REVIEW_RUNTIME_CAPABILITY)) {
    return "does not take a reviewer's verdict on its worker_done"
  }
  // Why: an older host drops the exclusion, so its own pick could be the author's account (ORCA-1524).
  const email = args.author.account?.email
  if (
    email &&
    !capabilities.includes(ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_EXCLUDED_RUNTIME_CAPABILITY)
  ) {
    return `cannot keep its account pick off the author's ${email}`
  }
  return null
}

const keepsOffText = (author: GameAgent): string =>
  author.account ? ` and keeps it off the author's account ${author.account.email}` : ''

const repoOn = (state: OrchestratorGameState, host: string): string | null => {
  const launch = state.hostCapacity?.find((row) => row.host === host)?.launch
  return launch?.kind === 'ready' ? `id:${launch.repo.id}` : null
}

async function namedHostOf(args: Args, on: string): Promise<GameReviewerPlacement> {
  const repo = args.repo ?? repoOn(args.state, on)
  if (repo === null) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Orca has no repo of this project on ${on}; name it with --repo <selector on ${on}>.`
    )
  }
  const gap = await hostGapOf(args, on)
  if (gap !== null) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      `${on} ${gap}; update Orca there, or leave --on out.`
    )
  }
  const email = args.author.account?.email
  // Why: on the author's own host, auto or its email could share the author's login.
  if (
    on === args.author.remote?.host &&
    (!args.account || args.account === 'auto' || args.account === email)
  ) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${args.key}'s author runs on ${on}; name another account there with --account <email>.`
    )
  }
  return { remote: { on, repo }, why: `on ${on}, as --on named${keepsOffText(args.author)}` }
}

/**
 * A reviewer prefers a paired host with room that is not its author's and takes the verdict;
 * otherwise it runs on this Orca, with the same gates as a local member (ORCA-1516).
 */
export async function gameReviewerPlacementOf(args: Args): Promise<GameReviewerPlacement> {
  if (args.on !== undefined) {
    return namedHostOf(args, args.on)
  }
  const capacity = args.state.hostCapacity ?? []
  const skipped: string[] = []
  const candidates = args.hosts
    .filter((one) => one.status === 'ok' && one.host !== args.author.remote?.host)
    .filter((one) => repoOn(args.state, one.host) !== null && one.free > 0)
    .filter((one) => gameHostBusyRefusalOf(capacity, one.host, args.key) === null)
    .sort((a, b) => b.free - a.free)
  for (const one of candidates) {
    const startBlock = args.startBlocks?.get(one.host)
    if (startBlock) {
      skipped.push(gameHostStartBlockSkipOf(startBlock))
      continue
    }
    const gap = await hostGapOf(args, one.host)
    if (gap === null) {
      return {
        remote: { on: one.host, repo: repoOn(args.state, one.host)! },
        why: `on ${one.host}, a paired host with room that is not the author's${keepsOffText(args.author)}`
      }
    }
    skipped.push(`${one.host} ${gap}`)
  }
  const none = candidates.length === 0 ? ['no other paired host has room for it'] : skipped
  return { remote: null, why: `on this Orca: ${none.join('; ')}` }
}
