import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { newGameLeadAlertsOf, type GameLeadAlert } from '../../shared/orchestrator-game-lead-alerts'
import { gameSweepOf } from '../../shared/orchestrator-game-sweep'
import { isStoppedLeftover } from '../../shared/orchestrator-game-stopped-members'
import type { GameFleetInput } from '../../shared/orchestrator-game-fleet-verbs'

/** `orca game watch --lead` as a stream that outlives a lost runtime, and repeats nothing after one (ORCA-1338). */

export type LeadWatchDeps = {
  sleep: (ms: number) => Promise<void>
  now: () => number
  print: (line: string) => void
}

export const realLeadWatchDeps: LeadWatchDeps = {
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
  print: (line) => console.log(line)
}

type GameFleetWait = { version: number; changed: boolean }

const WAIT_MS = 25_000
// Why the grace: the socket must outlast the host's own wait, or a quiet fleet reads as a dead Orca.
const SOCKET_GRACE_MS = 10_000
export const RECONNECT_MS = [2_000, 5_000, 10_000, 15_000, 30_000]
// Why not at once: one refused connection under load is not worth a lead's turn.
const LOST_REPORT_MS = 20_000
export const LEAD_WATCH_GIVE_UP_MS = 30 * 60_000
// Why: a just-restarted Orca reads members whose panes have not reconnected yet as gone (ORCA-728).
export const LEAD_WATCH_SETTLE_MS = 3 * 60_000

const CONNECTION_LOST_CODES: ReadonlySet<string> = new Set([
  'runtime_unavailable',
  'runtime_busy',
  'remote_runtime_busy',
  'runtime_timeout'
])

export const isConnectionLost = (error: unknown): boolean =>
  error instanceof RuntimeClientError && CONNECTION_LOST_CODES.has(error.code)

export const codeOf = (error: unknown): string =>
  error instanceof RuntimeClientError ? error.code : 'error'

export const messageOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim()

export const START_AGAIN = 'Start it again: orca game watch --lead'

/**
 * The alerts this lead was already told; on its host so a restarted watch repeats none. `quiet` and
 * `stopped` ride along so a restart inside a stopped member's grace neither cuts nor swallows it (ORCA-1623).
 */
export type LeadWatchCursor = {
  printed: Set<string>
  quiet: Set<string>
  stopped: Map<string, number>
  save: () => Promise<void>
}

// Why NUL-led entries in the alert list: an older host stores them as is, and an older watch drops them.
const QUIET_ENTRY = '\0quiet\0'
const STOPPED_ENTRY = '\0stopped\0'

function cursorOf(alerts: readonly string[]): Omit<LeadWatchCursor, 'save'> {
  const cursor = {
    printed: new Set<string>(),
    quiet: new Set<string>(),
    stopped: new Map<string, number>()
  }
  for (const entry of alerts) {
    if (entry.startsWith(QUIET_ENTRY)) {
      cursor.quiet.add(entry.slice(QUIET_ENTRY.length))
    } else if (entry.startsWith(STOPPED_ENTRY)) {
      const [ticket, since] = entry.slice(STOPPED_ENTRY.length).split('\0')
      if (ticket && Number.isFinite(Number(since))) {
        cursor.stopped.set(ticket, Number(since))
      }
    } else {
      cursor.printed.add(entry)
    }
  }
  return cursor
}

const entriesOf = (cursor: Omit<LeadWatchCursor, 'save'>): string[] => [
  ...cursor.printed,
  ...[...cursor.quiet].map((key) => `${QUIET_ENTRY}${key}`),
  ...[...cursor.stopped].map(([ticket, since]) => `${STOPPED_ENTRY}${ticket}\0${since}`)
]

export async function readLeadWatchCursor(
  client: RuntimeClient,
  key: string | undefined
): Promise<LeadWatchCursor> {
  type Stored = { cursor: { alerts: string[] } | null }
  // Why settle: an older host has no cursor; the watch then remembers in memory only.
  const stored = key
    ? await client
        .call<Stored>('game.leadWatchCursor', { key })
        .then(({ result }) => result.cursor)
        .catch(() => null)
    : null
  const cursor: LeadWatchCursor = { ...cursorOf(stored?.alerts ?? []), save: async () => {} }
  let saved = JSON.stringify(entriesOf(cursor))
  cursor.save = async () => {
    const alerts = entriesOf(cursor)
    const now = JSON.stringify(alerts)
    if (!key || now === saved) {
      return
    }
    const ack = { key, alerts }
    // Why settle: a lost save only repeats a line after the next restart.
    await client.call('game.leadWatchAck', ack).then(
      () => {
        saved = now
      },
      () => undefined
    )
  }
  return cursor
}

/** The alerts to print now; while Orca settles after a (re)connect, a cleared alert stays told. */
export function freshLeadAlertsOf(
  alerts: readonly GameLeadAlert[],
  printed: Set<string>,
  isSettling: boolean
): GameLeadAlert[] {
  const told = isSettling ? [...printed] : []
  const fresh = newGameLeadAlertsOf(alerts, printed)
  for (const key of told) {
    printed.add(key)
  }
  return fresh
}

/**
 * Forgets each key the last read held quiet whose alert is loud now, so it prints: a stopped
 * member's leftover once a new member holds its ticket (ORCA-1620) or its release grace ends
 * (ORCA-1623). `quiet` becomes this read's.
 */
export function forgetUnquietedAlerts(
  alerts: readonly GameLeadAlert[],
  printed: Set<string>,
  quiet: Set<string>
): void {
  const loud = new Set(alerts.flatMap((one) => (one.quiet ? [] : [one.key])))
  for (const key of quiet) {
    if (loud.has(key)) {
      printed.delete(key)
    }
  }
  quiet.clear()
  for (const one of alerts) {
    if (one.quiet && !loud.has(one.key)) {
      quiet.add(one.key)
    }
  }
}

/** One alert per member `game sweep` would free, so the lead closes them without being asked. */
export function sweepAlertsOf(
  state: GameFleetInput,
  stopped: ReadonlyMap<string, number> = new Map(),
  now: number = Date.now()
): GameLeadAlert[] {
  // Why not leftovers: the member's own `found` alert names them, once (ORCA-1664).
  return gameSweepOf(state).flatMap((entry) =>
    entry.foundOnHost
      ? []
      : [
          {
            key: `sweep:${entry.row.ticket ?? entry.row.name}`,
            line: `${entry.row.ticket ?? entry.row.name} ${entry.reason}: free it with orca game sweep --close.`,
            ...(isStoppedLeftover(entry.row, stopped, now) ? { quiet: true as const } : {})
          }
        ]
  )
}

/** `connected` is true on the first read after the watch (re)connected to Orca. */
type Tick = (changed: boolean, connected: boolean) => Promise<void>

/** Long-polls the fleet for `tick`, reconnecting through a lost or busy runtime; ends only past the give-up. */
export async function watchLeadFleet(
  client: RuntimeClient,
  tick: Tick,
  deps: LeadWatchDeps
): Promise<never> {
  let since: number | null = null
  let isReady = false
  let lostAt: number | null = null
  let isLostReported = false
  let attempt = 0
  for (;;) {
    try {
      const { result } =
        since === null
          ? await client.call<GameFleetWait>('game.fleetWait', {})
          : await client.call<GameFleetWait>(
              'game.fleetWait',
              { since, timeoutMs: WAIT_MS },
              { timeoutMs: WAIT_MS + SOCKET_GRACE_MS }
            )
      if (isLostReported && lostAt !== null) {
        const seconds = Math.round((deps.now() - lostAt) / 1000)
        deps.print(`alert watch reconnected to Orca after ${seconds} s: alerts resume.`)
      }
      lostAt = null
      isLostReported = false
      attempt = 0
      const isFirst = since === null
      if (!isReady) {
        deps.print(`ready ${result.version}`)
        isReady = true
      }
      since = result.version
      await tick(isFirst || result.changed, isFirst)
    } catch (error) {
      if (!isConnectionLost(error)) {
        deps.print(`alert watch stopped: ${messageOf(error)}. ${START_AGAIN}`)
        throw error
      }
      const now = deps.now()
      lostAt ??= now
      if (now - lostAt >= LEAD_WATCH_GIVE_UP_MS) {
        deps.print(
          `alert watch stopped: Orca's runtime has not answered for ${LEAD_WATCH_GIVE_UP_MS / 60_000} min (${codeOf(error)}). ${START_AGAIN}`
        )
        throw error
      }
      if (!isLostReported && now - lostAt >= LOST_REPORT_MS) {
        deps.print(
          `alert watch lost Orca's runtime (${codeOf(error)}): it keeps reconnecting, and says so when it is back.`
        )
        isLostReported = true
      }
      // Why from zero: a restarted Orca counts fleet versions from its own start.
      since = null
      await deps.sleep(RECONNECT_MS[Math.min(attempt, RECONNECT_MS.length - 1)])
      attempt += 1
    }
  }
}
