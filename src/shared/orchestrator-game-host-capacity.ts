import { gameFleetReportOf } from './orchestrator-game-fleet-verbs'
import { gameHostAdvisorOf, gameHostAdvisorText } from './orchestrator-game-host-advisor'
import { gameHostSplitOf, LOCAL_GAME_HOST, type GameHostLoad } from './orchestrator-game-host-load'
import { DEFAULT_GAME_LEAD } from './orchestrator-game-lead'
import type { GameHostLaunch } from './orchestrator-game-member-repo-scope'
import type { OrchestratorGameState } from './orchestrator-game-state'
import type { HostAdvisor } from './process-stats-types'

/** The host fields of a `diagnostics.memory` snapshot, which every paired host answers. */
export type GameHostMachine = {
  cpuCoreCount: number
  totalMemory: number
  availableMemory: number
  /**
   * The host sent only free pages, which is no measure of what is available outside Windows
   * (ORCA-1836): show memory unknown and never low. Absent from a reading that is good or an older Orca.
   */
  availableMemoryUnknown?: true
  /** Null where the host reports none. */
  loadAverage1m: number | null
  /** Absent from a host older than ORCA-1252 or one that cannot read it: unknown, never zero. */
  cpuUsagePercent?: number
  workspaceDiskTotal?: number
  workspaceDiskFree?: number
  /** Jev's install and router switch on the host (ORCA-1606); absent from an older host. */
  advisor?: HostAdvisor
}

/** `lastSeenAt`: when the host last answered, absent when Orca never saw it answer. */
export type GameHostReading =
  | { kind: 'ok'; machine: GameHostMachine }
  | { kind: 'unreachable'; lastSeenAt?: number }

/**
 * One host as a lead's game state publishes it (ORCA-841); `cap` while it publishes one (ORCA-888).
 * `launch` on a paired host only, and absent from an older Orca's state (ORCA-1207).
 */
export type GameHostCapacity = {
  host: string
  running: number
  cap?: number
  /** Other projects' members within `running` (ORCA-1284). */
  others?: { repo: string; running: number }[]
  launch?: GameHostLaunch
} & (({ status: 'ok' } & GameHostMachine) | { status: 'unreachable'; lastSeenAt?: number })

const GB = 1024 ** 3
// Why: one member's share in the default cap (orchestrator-game-lead.ts); under 10% free macOS compresses.
const LOW_MEMORY_BYTES = 4 * GB
// Why 10 GB: a fresh worktree with its dependencies can take several.
const LOW_DISK_BYTES = 10 * GB

const isPositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

const isAtLeastZero = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0

export function gameHostCpuAndDiskOf(
  fields: Record<string, unknown>
): Pick<GameHostMachine, 'cpuUsagePercent' | 'workspaceDiskTotal' | 'workspaceDiskFree'> {
  const { cpuUsagePercent, workspaceDiskTotal, workspaceDiskFree } = fields
  return {
    ...(isAtLeastZero(cpuUsagePercent) && cpuUsagePercent <= 100 ? { cpuUsagePercent } : {}),
    ...(isPositive(workspaceDiskTotal) && isAtLeastZero(workspaceDiskFree)
      ? { workspaceDiskTotal, workspaceDiskFree: Math.min(workspaceDiskFree, workspaceDiskTotal) }
      : {})
  }
}

/**
 * `processMemoryMetric` from the same `diagnostics.memory` snapshot: `working-set` is Windows, whose
 * free memory is the available one; absent, a free-pages figure cannot be told apart and stays read.
 */
export function gameHostMachineOf(
  raw: unknown,
  processMemoryMetric?: unknown
): GameHostMachine | null {
  const fields = (raw ?? {}) as Record<string, unknown>
  const { cpuCoreCount, totalMemory, availableMemory, loadAverage1m } = fields
  if (!isPositive(cpuCoreCount) || !isPositive(totalMemory)) {
    return null
  }
  const advisor = gameHostAdvisorOf(fields.advisor)
  return {
    cpuCoreCount,
    totalMemory,
    availableMemory: isPositive(availableMemory) ? Math.min(availableMemory, totalMemory) : 0,
    ...(fields.availableMemorySource === 'free-memory' && processMemoryMetric === 'rss'
      ? { availableMemoryUnknown: true as const }
      : {}),
    // Why a zero is none: Windows' os.loadavg() is always zero, and a live Orca host never idles at 0.00.
    loadAverage1m: isPositive(loadAverage1m) ? loadAverage1m : null,
    ...gameHostCpuAndDiskOf(fields),
    ...(advisor ? { advisor } : {})
  }
}

/** A whole `diagnostics.memory` snapshot, which says the host's process metric beside its machine. */
export function gameHostMachineOfSnapshot(raw: unknown): GameHostMachine | null {
  const { host, processMemoryMetric } = (raw ?? {}) as Record<string, unknown>
  return gameHostMachineOf(host, processMemoryMetric)
}

type Readings = readonly { host: string; reading: GameHostReading }[]

/** Paired host name to whether this lead's members can start there. */
export type GameHostLaunches = ReadonlyMap<string, GameHostLaunch>

/** Each host's machine over its ORCA-888 load, so its count is the one `game launch` refuses on. */
export function gameHostCapacitiesOf(
  readings: Readings,
  loads: readonly GameHostLoad[],
  launches?: GameHostLaunches | null
): GameHostCapacity[] {
  const machines = new Map(readings.map((one) => [one.host, one.reading]))
  return loads.map(({ host, running, cap, status, others }): GameHostCapacity => {
    const reading = machines.get(host)
    const launch = host === LOCAL_GAME_HOST ? undefined : launches?.get(host)
    const base = {
      host,
      running,
      ...(status === 'ok' ? { cap } : {}),
      ...(others ? { others } : {}),
      ...(launch ? { launch } : {})
    }
    if (reading?.kind === 'ok') {
      return { ...base, status: 'ok', ...reading.machine }
    }
    const lastSeenAt = reading?.lastSeenAt
    return { ...base, status: 'unreachable', ...(lastSeenAt === undefined ? {} : { lastSeenAt }) }
  })
}

/** A lead with per-host caps gets the rows; one with no saved host gets this machine as `localHost`. */
export function withGameHostCapacity(
  state: OrchestratorGameState,
  readings: Readings | null,
  launches?: GameHostLaunches | null
): OrchestratorGameState {
  if (state.role !== 'lead' || !readings) {
    return state
  }
  const loads = gameFleetReportOf(state).hosts
  if (loads) {
    return { ...state, hostCapacity: gameHostCapacitiesOf(readings, loads, launches) }
  }
  // Why only alone: a saved host whose cap could not be read is still another machine.
  if (readings.length !== 1) {
    return state
  }
  const cap = (state.lead ?? DEFAULT_GAME_LEAD).cap
  const alone = gameFleetReportOf({
    ...state,
    hosts: [{ host: LOCAL_GAME_HOST, cap, status: 'ok' }]
  })
  const local = alone.hosts?.filter((one) => one.host === LOCAL_GAME_HOST) ?? []
  const [localHost] = gameHostCapacitiesOf(readings, local)
  return localHost ? { ...state, localHost } : state
}

const gbOf = (bytes: number): string =>
  bytes < 10 * GB ? (bytes / GB).toFixed(1) : String(Math.round(bytes / GB))

export const gameHostMemoryIsLow = (one: GameHostMachine): boolean =>
  !one.availableMemoryUnknown &&
  (one.availableMemory < LOW_MEMORY_BYTES || one.availableMemory < one.totalMemory * 0.1)

const memoryFiguresOf = (one: GameHostMachine): string =>
  one.availableMemoryUnknown
    ? `memory unknown of ${gbOf(one.totalMemory)} GB`
    : `${gbOf(one.availableMemory)} of ${gbOf(one.totalMemory)} GB free`

/** Low on the volume that holds its workspaces; never for a host that sends no disk (an older Orca). */
export function gameHostDiskIsLow(one: GameHostMachine): boolean {
  const { workspaceDiskTotal: total, workspaceDiskFree: free } = one
  return total !== undefined && free !== undefined && (free < LOW_DISK_BYTES || free < total * 0.1)
}

// Why CPU first: macOS I/O (Spotlight, mediaanalysisd) lifts load past the cores at 22% CPU (ORCA-1537).
const BUSY_CPU_PERCENT = 90
// Why: the lead's own machine keeps a quarter of its cores for its leads, so it refuses sooner (ORCA-1284).
const LEAD_MACHINE_CPU_PERCENT = 75
const LEAD_MACHINE_LOAD_SHARE = 0.75

/** Busy by CPU use; by a load over its cores only when the host sends no CPU reading (an older Orca). */
export function gameHostIsBusy(one: GameHostMachine, leadMachine = false): boolean {
  if (one.cpuUsagePercent !== undefined) {
    return one.cpuUsagePercent >= (leadMachine ? LEAD_MACHINE_CPU_PERCENT : BUSY_CPU_PERCENT)
  }
  const load = one.loadAverage1m
  return load !== null && load >= one.cpuCoreCount * (leadMachine ? LEAD_MACHINE_LOAD_SHARE : 1)
}

const flagsOf = (one: GameHostMachine): string[] => [
  ...(gameHostMemoryIsLow(one) ? ['low memory'] : []),
  ...(gameHostDiskIsLow(one) ? ['low disk'] : []),
  ...(gameHostIsBusy(one) ? ['busy'] : [])
]

const LAUNCH_FLAGS: Record<GameHostLaunch['kind'], string | null> = {
  ready: null,
  unregistered: 'project not registered',
  refused: 'refused by repo scope',
  unanswered: 'repos not answering'
}

/** Why a launch on `host` must wait while it is busy or low on memory, or null when it may start. */
export function gameHostBusyRefusalOf(
  capacity: readonly GameHostCapacity[],
  host: string,
  ticket: string
): string | null {
  const one = capacity.find((row) => row.host === host)
  if (one?.status !== 'ok') {
    return null
  }
  const lead = host === LOCAL_GAME_HOST
  const load = one.loadAverage1m
  const busy = gameHostIsBusy(one, lead)
  const low = gameHostMemoryIsLow(one)
  if (!busy && !low) {
    return null
  }
  const what = [...(busy ? ['busy'] : []), ...(low ? ['low on memory'] : [])].join(' and ')
  const headroom =
    busy && lead ? '; this lead’s machine keeps a quarter of its cores for its leads' : ''
  const cores =
    load === null
      ? `${one.cpuCoreCount} cores`
      : `load ${load.toFixed(1)} on ${one.cpuCoreCount} cores`
  const cpu = one.cpuUsagePercent === undefined ? '' : `cpu ${one.cpuUsagePercent}%, `
  const reading = `${cpu}${cores}, ${memoryFiguresOf(one)}${headroom}`
  return `${host} is ${what} (${reading}): launch ${ticket} later, on another host, or with --past-busy "<why>".`
}

const diskFiguresOf = (one: GameHostMachine): string[] =>
  one.workspaceDiskFree === undefined || one.workspaceDiskTotal === undefined
    ? []
    : [`${gbOf(one.workspaceDiskFree)} of ${gbOf(one.workspaceDiskTotal)} GB disk free`]

/** A warning that `host` is short of disk for `ticket`'s worktree, or null; it never refuses the launch. */
export function gameHostLowDiskWarningOf(
  capacity: readonly GameHostCapacity[],
  host: string,
  ticket: string
): string | null {
  const one = capacity.find((row) => row.host === host)
  if (one?.status !== 'ok' || !gameHostDiskIsLow(one)) {
    return null
  }
  const [disk] = diskFiguresOf(one)
  return `${host} is low on disk (${disk} on its workspaces volume): ${ticket} starts anyway, but its worktree and installs may fill it.`
}

/** `game fleet` and `game state` text: one line per host under `Hosts:`. */
export function formatGameHostCapacity(hosts: readonly GameHostCapacity[]): string[] {
  const width = Math.max(...hosts.map((one) => one.host.length))
  return [
    'Hosts:',
    ...hosts.map((one) => {
      const figures =
        one.status === 'ok'
          ? [
              `${one.cpuCoreCount} cores`,
              memoryFiguresOf(one),
              ...diskFiguresOf(one),
              ...(one.loadAverage1m === null ? [] : [`load ${one.loadAverage1m.toFixed(1)}`]),
              ...(one.cpuUsagePercent === undefined ? [] : [`cpu ${one.cpuUsagePercent}%`]),
              ...flagsOf(one),
              ...(one.advisor ? [gameHostAdvisorText(one.advisor)] : [])
            ]
          : ['not answering']
      const running = `${one.cap === undefined ? one.running : `${one.running}/${one.cap}`} running${gameHostSplitOf(one)}`
      const launch = one.launch ? LAUNCH_FLAGS[one.launch.kind] : null
      return `  ${one.host.padEnd(width)}  ${[running, ...figures, ...(launch ? [launch] : [])].join(' · ')}`
    })
  ]
}
