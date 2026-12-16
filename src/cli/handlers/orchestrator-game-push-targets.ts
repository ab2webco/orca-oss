import type { CommandHandler } from '../dispatch'
import { RuntimeClientError } from '../runtime-client'
import { gameStopTargetsOf } from '../../shared/orchestrator-game-stop-targets'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import type { GameStopWorker } from './orchestrator-game-stop'

type Client = Parameters<CommandHandler>[0]['client']

/**
 * The members `orca game push <key>...` names, or undefined to push every member. Keys match as in
 * `game stop`; a key that names no member or several refuses the push before anything is sent.
 */
export async function gamePushMembersOf(
  client: Client,
  state: Parameters<typeof gameStopTargetsOf>[0],
  flags: Map<string, string | boolean>
): Promise<ReadonlySet<GameAgent> | undefined> {
  if (!flags.has('tickets')) {
    return undefined
  }
  const raw = flags.get('tickets')
  const keys = typeof raw === 'string' ? raw.split(/[\s,]+/).filter(Boolean) : []
  if (keys.length === 0) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Name the members to push, or leave --tickets out.'
    )
  }
  // Why: a dispatch id names its member only through the worker list.
  const { workers } = (
    await client.call<{ workers: GameStopWorker[] }>('orchestration.workerList', {})
  ).result
  const { targets, missing, ambiguous } = gameStopTargetsOf(state, keys, workers)
  const problems = [
    ...missing.map((key) => `${key} names no member`),
    ...ambiguous.map(
      ({ key, matches }) =>
        `${key} names ${matches.length} members; use one key: ${matches.map((one) => `${one.name} ${one.key}`).join(', ')}`
    )
  ]
  if (problems.length > 0) {
    throw new RuntimeClientError('invalid_argument', `Nothing pushed: ${problems.join('; ')}.`)
  }
  return new Set(targets.map((target) => target.agent))
}
