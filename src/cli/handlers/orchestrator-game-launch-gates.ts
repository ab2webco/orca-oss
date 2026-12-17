import { RuntimeClientError } from '../runtime-client'
import {
  gameHostBusyRefusalOf,
  gameHostLowDiskWarningOf
} from '../../shared/orchestrator-game-host-capacity'
import {
  gameHostLoadFor,
  LOCAL_GAME_HOST,
  type GameHostLoad
} from '../../shared/orchestrator-game-host-load'
import { gameHostStartBlockRefusalOf } from '../../shared/orchestrator-game-host-start-block'
import type { CommandHandler } from '../dispatch'
import { readGameHostStartBlocks } from './orchestrator-game-board-call'

type Client = Parameters<CommandHandler>[0]['client']
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'

/** Throws `refusal` unless `--<flag> "<why>"` overrides it, then prints why the launch went past. */
export function refuseUnlessPast(
  flags: ReadonlyMap<string, string | boolean>,
  refusal: string | null,
  past: { flag: string; label: string }
): void {
  if (!refusal) {
    return
  }
  const why = flags.get(past.flag)
  if (typeof why !== 'string' || why.trim() === '') {
    throw new RuntimeClientError('cap_reached', refusal)
  }
  console.error(`${past.label}: ${why.trim()}`)
}

type LaunchHostState = Pick<OrchestratorGameState, 'hostCapacity' | 'localHost'>

function launchHostOf(
  state: LaunchHostState,
  hosts: readonly GameHostLoad[] | undefined,
  on: string | null
) {
  const host = gameHostLoadFor(hosts ?? [], on)?.host ?? on ?? LOCAL_GAME_HOST
  const capacity = state.hostCapacity ?? (state.localHost ? [state.localHost] : [])
  return { host, capacity }
}

/** The busy refusal for the machine a launch lands on: `--on`'s, by name or id, else this one. */
export function launchBusyRefusalOf(
  state: LaunchHostState,
  hosts: readonly GameHostLoad[] | undefined,
  on: string | null,
  ticket: string
): string | null {
  const { host, capacity } = launchHostOf(state, hosts, on)
  return gameHostBusyRefusalOf(capacity, host, ticket)
}

/** The low-disk warning for the machine a launch lands on, which the launch prints and goes past. */
export function launchLowDiskWarningOf(
  state: LaunchHostState,
  hosts: readonly GameHostLoad[] | undefined,
  on: string | null,
  ticket: string
): string | null {
  const { host, capacity } = launchHostOf(state, hosts, on)
  return gameHostLowDiskWarningOf(capacity, host, ticket)
}

/** The paired host `--on` names, by name or id, as the fleet calls it; null for this Orca. */
export function launchStartHostOf(
  hosts: readonly GameHostLoad[] | undefined,
  on: string | null
): string | null {
  return on === null ? null : (gameHostLoadFor(hosts ?? [], on)?.host ?? on)
}

/** Refuses a start on a paired host whose last member start stopped at agent startup, unless --past-start-block says why (ORCA-1798). */
export async function refuseStartBlockedHost(
  flags: ReadonlyMap<string, string | boolean>,
  client: Client,
  hosts: readonly GameHostLoad[] | undefined,
  on: string | null,
  ticket: string
): Promise<void> {
  if (on === null) {
    return
  }
  const blocks = await readGameHostStartBlocks(client)
  refuseUnlessPast(
    flags,
    gameHostStartBlockRefusalOf(blocks, launchStartHostOf(hosts, on), ticket),
    {
      flag: 'past-start-block',
      label: 'Starting on a host that stalled its last start'
    }
  )
}
