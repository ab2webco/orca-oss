import type { GameQueueEntry } from './orchestrator-game-project-work'
import {
  failedChecksOf,
  isOwnQueueDeparture,
  queueDepartureLineOf,
  unprovenQueueDepartureLineOf
} from './orchestrator-game-queue-departure'
import type {
  GameLeadAlert,
  GameLeadAlertInput,
  GameLeadAlertMemory
} from './orchestrator-game-lead-alerts'

/** The lead watch's merge-queue lines: entries that failed, left, sat past 3 h, or whose run stalled. */

export const GAME_QUEUE_ALERT_BUDGETS_MS = {
  queueEntry: 180 * 60_000,
  queueRun: 60 * 60_000
} as const

// Why a day: a queue read that lists a merged entry again, then loses it, is not a second departure.
const LEFT_TOLD_MS = 24 * 60 * 60_000

const minutesOf = (ms: number): number => Math.floor(ms / 60_000)

/** Entries the last read listed that this read does not; none while the queue is unread. */
export function queueLeftOf(state: GameLeadAlertInput, memory: GameLeadAlertMemory) {
  const entries = state.project?.queue?.entries
  const ids = new Set(entries?.map((one) => one.id))
  return entries ? (memory.queue?.filter((one) => !ids.has(one.id)) ?? []) : []
}

function leftQueueAlertOf(
  entry: GameQueueEntry,
  state: GameLeadAlertInput,
  memory: GameLeadAlertMemory
): Omit<GameLeadAlert, 'key'> {
  const departure = memory.departures.get(entry.id)
  // Why not "open" too: the cached review still says open after the queue merged it (#1304, #1404).
  const review = state.agents.find((agent) => agent.review?.url === entry.url)?.review
  const merged = departure
    ? departure.state === 'merged' || departure.reason === 'merged'
    : review?.state === 'merged'
  const line = departure
    ? queueDepartureLineOf(entry.id, departure)
    : merged
      ? `${entry.id} merged from the queue: close its ticket and clean up its member.`
      : unprovenQueueDepartureLineOf(entry.id)
  // Why: a member whose review already says merged has its own `merged` line, with its ticket's state.
  const memberSaysIt = merged && hasMergedMember(state, entry.url)
  if (merged && !memberSaysIt) {
    memory.mergedTold.add(entry.url)
  }
  return (departure && isOwnQueueDeparture(departure)) || memberSaysIt
    ? { line, quiet: true }
    : { line }
}

const hasMergedMember = (state: GameLeadAlertInput, url: string): boolean =>
  state.agents.some(
    (agent) =>
      agent.isMember &&
      !agent.isLeader &&
      agent.review?.url === url &&
      agent.review.state === 'merged'
  )

function departureAlertsOf(
  state: GameLeadAlertInput,
  memory: GameLeadAlertMemory,
  now: number
): GameLeadAlert[] {
  for (const [key, at] of memory.leftTold) {
    if (now - at >= LEFT_TOLD_MS) {
      memory.leftTold.delete(key)
    }
  }
  const alerts = queueLeftOf(state, memory).map((gone): GameLeadAlert => {
    const alert = leftQueueAlertOf(gone, state, memory)
    // Why the entry's enqueue time, not now: a new queuing is news again, a flapping read is not.
    const key = `left:${gone.id}:${gone.since ?? ''}:${alert.line}`
    const told = memory.leftTold.has(key)
    memory.leftTold.set(key, memory.leftTold.get(key) ?? now)
    return {
      key,
      ...alert,
      subjects: [gone.id],
      ...(told ? { quiet: true } : {})
    }
  })
  memory.departures.clear()
  return alerts
}

// Why GitHub's job times: elapsed time alone flagged runs that were moving and lost its clock on each restart.
function runAlertOf(
  entry: GameQueueEntry,
  memory: GameLeadAlertMemory,
  now: number
): GameLeadAlert | null {
  const since = memory.checksSince.get(entry.id) ?? now
  memory.checksSince.set(entry.id, since)
  const run = entry.run
  if (run && run.failed.length > 0) {
    return {
      key: `run-failed:${entry.id}:${run.failed.map((one) => one.name).join(',')}`,
      line: `${entry.id} queue run has a failed job (${failedChecksOf(run.failed)}): find the cause before it drops.`,
      subjects: [entry.id]
    }
  }
  const quietSince = run?.progressAt ?? since
  if (now - quietSince < GAME_QUEUE_ALERT_BUDGETS_MS.queueRun) {
    return null
  }
  // Why the old line without a run: a host older than it sends no job times, only how long it ran.
  const line = run
    ? `${entry.id} queue run has had no job progress for ${minutesOf(now - quietSince)}+ min: check the merge_group run.`
    : `${entry.id} queue run ${minutesOf(now - since)}+ min, past its budget: check the merge_group run.`
  return {
    key: `run:${entry.id}:${run?.progressAt ?? ''}`,
    line,
    subjects: [entry.id]
  }
}

export function queueAlertsOf(
  state: GameLeadAlertInput,
  memory: GameLeadAlertMemory,
  now: number
): GameLeadAlert[] {
  const entries = state.project?.queue?.entries
  // Why: an unread queue (absent, or null on a low budget) says nothing about what left it.
  if (!entries) {
    return []
  }
  const alerts = departureAlertsOf(state, memory, now)
  for (const id of memory.checksSince.keys()) {
    if (!entries.some((one) => one.id === id && one.state === 'checks')) {
      memory.checksSince.delete(id)
    }
  }
  for (const entry of entries) {
    if (entry.state === 'failed') {
      alerts.push({
        key: `failed:${entry.id}`,
        line: `${entry.id} failed in the merge queue: find the cause.`,
        subjects: [entry.id]
      })
    }
    if (entry.since !== null && now - entry.since >= GAME_QUEUE_ALERT_BUDGETS_MS.queueEntry) {
      alerts.push({
        key: `stuck:${entry.id}`,
        line: `${entry.id} in the merge queue ${minutesOf(now - entry.since)}+ min, past its budget: find why.`,
        subjects: [entry.id]
      })
    }
    const run = entry.state === 'checks' ? runAlertOf(entry, memory, now) : null
    if (run) {
      alerts.push(run)
    }
  }
  memory.queue = entries
  return alerts
}
