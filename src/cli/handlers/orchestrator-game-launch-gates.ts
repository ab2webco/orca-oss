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
import { gameFleetReportOf } from '../../shared/orchestrator-game-fleet-verbs'
import { gameHostRefusalOf } from '../../shared/orchestrator-game-host-load'
import { openPrCapRefusalOf } from '../../shared/orchestrator-game-open-prs'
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

/** `game launch`'s host, open-PR, busy and start-block gates, and its low-disk warning, before any name or task. */
export async function checkGameLaunchHostGates(args: {
  flags: ReadonlyMap<string, string | boolean>
  client: Client
  state: OrchestratorGameState
  ticket: string
  remote: { on: string } | null
}): Promise<void> {
  const { flags, client, state, ticket } = args
  const on = args.remote?.on ?? null
  const fleet = gameFleetReportOf(state)
  const refusal = gameHostRefusalOf(fleet.hosts ?? [], fleet, on, ticket)
  if (refusal) {
    throw new RuntimeClientError('cap_reached', refusal)
  }
  refuseUnlessPast(flags, openPrCapRefusalOf(state, ticket), {
    flag: 'past-pr-cap',
    label: 'Launching past the open-PR cap'
  })
  refuseUnlessPast(flags, launchBusyRefusalOf(state, fleet.hosts, on, ticket), {
    flag: 'past-busy',
    label: 'Launching on a busy host'
  })
  await refuseStartBlockedHost(flags, client, fleet.hosts, on, ticket)
  const lowDisk = launchLowDiskWarningOf(state, fleet.hosts, on, ticket)
  if (lowDisk) {
    console.error(lowDisk)
  }
}
