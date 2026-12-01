import { RuntimeClientError } from '../runtime-client'
import { gameHostBusyRefusalOf } from '../../shared/orchestrator-game-host-capacity'
import type { GameHostLoad } from '../../shared/orchestrator-game-host-load'
import type { GameAgent, OrchestratorGameState } from '../../shared/orchestrator-game-state'
import { ORCHESTRATION_WORKER_DONE_REVIEW_RUNTIME_CAPABILITY } from '../../shared/protocol-version'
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
}

// Why the capability: an older host's strict worker_done refuses the verdict, so the gate would never record it.
async function takesReview(capabilitiesOf: HostCapabilitiesReader, host: string): Promise<boolean> {
  const capabilities = await capabilitiesOf(host).catch(() => [] as readonly string[])
  return capabilities.includes(ORCHESTRATION_WORKER_DONE_REVIEW_RUNTIME_CAPABILITY)
}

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
  if (!(await takesReview(args.capabilitiesOf, on))) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      `${on} does not take a reviewer's verdict on its worker_done; update Orca there, or leave --on out.`
    )
  }
  const email = args.author.account?.email
  // Why: a paired host picks its own account and takes no exclude, so auto there could pick the author's.
  if (
    on === args.author.remote?.host &&
    (!args.account || args.account === 'auto' || args.account === email)
  ) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${args.key}'s author runs on ${on}; name another account there with --account <email>.`
    )
  }
  return { remote: { on, repo }, why: `on ${on}, as --on named` }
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
    if (await takesReview(args.capabilitiesOf, one.host)) {
      return {
        remote: { on: one.host, repo: repoOn(args.state, one.host)! },
        why: `on ${one.host}, a paired host with room that is not the author's`
      }
    }
    skipped.push(`${one.host} does not take the verdict`)
  }
  const none = candidates.length === 0 ? ['no other paired host has room for it'] : skipped
  return { remote: null, why: `on this Orca: ${none.join('; ')}` }
}
