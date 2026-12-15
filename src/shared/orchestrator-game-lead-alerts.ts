import {
  gameFleetReportOf,
  mergeQueuedOf,
  ticketOfMember,
  type GameFleetInput
} from './orchestrator-game-fleet-verbs'
import type { GameQueueEntry } from './orchestrator-game-project-work'
import type { GameQueueDeparture } from './orchestrator-game-queue-departure'
import { GAME_QUEUE_ALERT_BUDGETS_MS, queueAlertsOf } from './orchestrator-game-queue-alerts'
import { GAME_LEAD_REPLY_ALERT_MINUTES, leadWaitAlertsOf } from './orchestrator-game-lead-wait'
import type { OrchestratorGameState } from './orchestrator-game-state'
import { readyToMergeAlertsOf, rememberQueuedHeads } from './orchestrator-game-ready-alerts'
import { startFailedAlertsOf } from './orchestrator-game-start-failed-alerts'
import {
  ciRedLineOf,
  hasPrNamingTicket,
  hasPrOnBranch,
  isStaleHead,
  mergedLineOf,
  noPrEvidenceOf
} from './orchestrator-game-member-pr-alerts'
import {
  emptyGameStoppedMembers,
  isStoppedLeftover,
  rememberStoppedMembers,
  type GameStoppedMembers
} from './orchestrator-game-stopped-members'

/** What `orca game watch --lead` prints: one line per condition the lead must act on (ORCA-1214). */

export const GAME_LEAD_ALERT_BUDGETS_MS = {
  // Why 4 min: the launch's worker start may take 3 tries of the CLI's 60 s call before it gives up.
  launching: 4 * 60_000,
  ...GAME_QUEUE_ALERT_BUDGETS_MS,
  queuedLaunch: 20 * 60_000,
  undeliveredMail: 10 * 60_000
} as const

/**
 * `quiet`: a condition the lead already acted on; its key stays held so it is not news again.
 * `subjects`: the tickets and PRs (`#1907`) it is about, which `game settle` holds (ORCA-1740).
 * `held`: its key names its state, so once told it stays told while its first subject's state holds.
 */
export type GameLeadAlert = {
  key: string
  line: string
  quiet?: true
  subjects?: string[]
  held?: true
}

export type GameLeadAlertInput = GameFleetInput &
  Pick<OrchestratorGameState, 'project' | 'duplicateLead' | 'stopped'>

/** What one watch remembers between reads: no host keeps these clocks or the previous queue. */
export type GameLeadAlertMemory = {
  /** Merge-queue entries at the last read that could see the queue; null before the first. */
  queue: GameQueueEntry[] | null
  /** When this watch first saw each entry run its checks, by PR id. */
  checksSince: Map<string, number>
  /** When this watch first saw each launch waiting on setup, by ticket. */
  queuedSince: Map<string, number>
  /** GitHub's own word on each entry that just left, read by the watch before wording it (ORCA-1273). */
  departures: Map<string, GameQueueDeparture>
  /** Members' PRs this watch saw in the queue, at the head they were queued at (ORCA-1616). */
  queuedHeads: Set<string>
  /** Members of this lead's fleet seen leaving it, whose found leftovers stay quiet (ORCA-1620). */
  members: GameStoppedMembers
  /** Queue departures this watch already told, by key, with when (ORCA-1740). */
  leftTold: Map<string, number>
  /** PRs whose merge the queue's line already told, so the member's own line stays quiet (ORCA-1740). */
  mergedTold: Set<string>
}

export const emptyGameLeadAlertMemory = (): GameLeadAlertMemory => ({
  queue: null,
  checksSince: new Map(),
  queuedSince: new Map(),
  departures: new Map(),
  queuedHeads: new Set(),
  members: emptyGameStoppedMembers(),
  leftTold: new Map(),
  mergedTold: new Set()
})

const minutesOf = (ms: number): number => Math.floor(ms / 60_000)

function memberAlertsOf(state: GameLeadAlertInput, memory: GameLeadAlertMemory, now: number) {
  const fleet = gameFleetReportOf(state, now)
  const queued = mergeQueuedOf(state)
  // Why: its message reached the lead as a report line, and leadWaitAlertsOf names it past the budget (ORCA-1700).
  const waitingOnLead = new Set(
    state.inboxes?.find((inbox) => inbox.key === 'lead')?.waiting.map((one) => one.from)
  )
  const reviewOf = new Map(
    state.agents.flatMap((one) => (one.review ? [[one.review.url, one.review] as const] : []))
  )
  const workOf = new Map(
    state.agents.flatMap((one) =>
      one.review && one.workItem ? [[one.review.url, one.workItem.statusGroup] as const] : []
    )
  )
  const alerts: GameLeadAlert[] = []
  const add = (who: string, kind: string, line: string, more: Partial<GameLeadAlert> = {}) => {
    alerts.push({
      key: `${kind}:${who}`,
      line: `${who} ${line}`,
      subjects: [who],
      ...more
    })
  }
  for (const row of fleet.rows) {
    const from = alerts.length
    const who = row.ticket ?? row.name
    const review = row.review ?? 'no PR'
    const pr = reviewOf.get(row.reviewUrl ?? '')
    const onPr = pr ? { subjects: [`#${pr.number}`, who], held: true as const } : {}
    if (row.next.startsWith('failed to start on ')) {
      // Alerted per start by startFailedAlertsOf.
    } else if (row.next.startsWith('gone from ')) {
      add(who, 'gone', `${row.next}. Compare its host worktree head with the pushed branch first.`)
    } else if (row.review?.endsWith(' merged')) {
      add(
        who,
        'merged',
        mergedLineOf(review, row.ticketStatus, workOf.get(row.reviewUrl ?? ''), row.next),
        memory.mergedTold.has(row.reviewUrl ?? '') ? { ...onPr, quiet: true } : onPr
      )
    } else if (row.found && (row.leftover || !row.stateKnown)) {
      // Why one key: a found pane turns idle, leftover or silent as its host answers, each once its own alert (ORCA-1664).
      add(who, 'found', row.next)
    } else if (row.phase === 'limited' || row.phase === 'needs-you') {
      add(who, row.phase, `${row.phase === 'limited' ? 'limited' : 'needs you'}: ${row.next}`)
    } else if (row.orphaned) {
      add(who, 'orphaned', row.next)
    } else if (!row.stateKnown && row.phase === 'unknown') {
      // Why: these rows left idle, whose alert was the only one that named the silent host (ORCA-1395).
      add(who, row.hostAnswered ? 'member-read-failed' : 'silent-host', row.next)
    } else if (
      row.phase === 'idle' &&
      row.review === null &&
      !waitingOnLead.has(row.ticket ?? row.name) &&
      !hasPrNamingTicket(state, row.ticket) &&
      !hasPrOnBranch(state, row.branch)
    ) {
      add(who, 'idle-no-pr', `idle with no PR (${noPrEvidenceOf(state, row)}): ${row.next}`)
    }
    const ciRed = ciRedLineOf(row, queued)
    if (ciRed && !isStaleHead(state, pr)) {
      // Why the head: a red that clears and returns on it is no news, a new red head is (ORCA-1740).
      add(who, `ci-red:${review}@${pr?.headSha ?? ''}`, ciRed, onPr)
    }
    if (isStoppedLeftover(row, memory.members.stopped, now)) {
      for (const one of alerts.slice(from)) {
        one.quiet = true
      }
    }
  }
  for (const one of fleet.paused) {
    // Why: the launch saves its record before its Dispatch exists, so a read between them is no pause (ORCA-1535).
    if (
      one.lastState === 'launching' &&
      now - Date.parse(one.since) < GAME_LEAD_ALERT_BUDGETS_MS.launching
    ) {
      continue
    }
    const why = one.lastState ? ` (last ${one.lastState})` : ''
    add(
      one.ticket,
      'paused',
      `paused${why}: orca game resume-members ${one.ticket}, or --discard to free it`,
      // Why: under the lead's own STOP a paused member is what it asked for (ORCA-1740).
      state.stopped && !state.stopped.unreadable ? { quiet: true } : {}
    )
  }
  const queuedNow = new Set(fleet.queued.map((one) => one.ticket))
  for (const ticket of memory.queuedSince.keys()) {
    if (!queuedNow.has(ticket)) {
      memory.queuedSince.delete(ticket)
    }
  }
  for (const one of fleet.queued) {
    const since = memory.queuedSince.get(one.ticket) ?? now
    memory.queuedSince.set(one.ticket, since)
    if (now - since >= GAME_LEAD_ALERT_BUDGETS_MS.queuedLaunch) {
      add(
        one.ticket,
        'queued',
        `launch queued ${minutesOf(now - since)}+ min, waiting on ${one.waitingOn}`
      )
    }
  }
  return alerts
}

// Why past, not at: launches stop at the cap, so only a member's own `gh pr create` passes it (ORCA-1301).
function prCapAlertsOf(state: GameLeadAlertInput): GameLeadAlert[] {
  const open = state.project?.reviews?.total
  const { cap } = gameFleetReportOf(state)
  return open !== undefined && open > cap
    ? [
        {
          key: `pr-cap:${open}`,
          line: `${open} open PRs, past the project's cap of ${cap}: a member opened PRs past it. Find who (gh pr list --author @me) and stop it before it opens more.`
        }
      ]
    : []
}

// Why: a send to a remote member returned ok while its host never took it (ORCA-1301).
function undeliveredMailAlertsOf(state: GameLeadAlertInput, now: number): GameLeadAlert[] {
  return state.agents.flatMap((agent) => {
    const remote = agent.remote
    const since = remote?.undeliveredSince ? Date.parse(remote.undeliveredSince) : Number.NaN
    if (
      !remote ||
      agent.state === 'done' ||
      !(now - since >= GAME_LEAD_ALERT_BUDGETS_MS.undeliveredMail)
    ) {
      return []
    }
    const who = ticketOfMember(agent) ?? agent.displayName ?? agent.paneKey
    const pane = agent.terminalHandle
      ? `orca terminal send --environment ${remote.host} --terminal ${agent.terminalHandle}`
      : `orca game member ${who}`
    return [
      {
        key: `undelivered:${who}:${remote.undeliveredSince}`,
        line: remote.undeliveredReason
          ? `${who} has not received lead mail for ${minutesOf(now - since)}+ min: ${remote.host} did not take it (${remote.undeliveredReason}), so the member has not seen it. Reach the pane: ${pane}`
          : `${who} has not received lead mail for ${minutesOf(now - since)}+ min: ${remote.host} has not taken it, so the member has not seen it. Check the host, or reach the pane: ${pane}`
      }
    ]
  })
}

// Why first: two leads on one conversation both read its mail and queue merges (ORCA-1283).
function duplicateLeadAlertsOf(state: GameLeadAlertInput): GameLeadAlert[] {
  const terminals = state.duplicateLead?.terminals ?? []
  if (terminals.length < 2) {
    return []
  }
  return [
    {
      key: `duplicate-lead:${terminals.join(',')}`,
      line: `lead conversation live in ${terminals.length} panes (${terminals.join(', ')}): keep one, close the others (orca terminal close --terminal <handle>).`
    }
  ]
}

/** Every alert that holds now; `memory` is updated in place for the next read. */
export function gameLeadAlertsOf(
  state: GameLeadAlertInput,
  memory: GameLeadAlertMemory,
  now: number
): GameLeadAlert[] {
  rememberQueuedHeads(state, memory.queuedHeads)
  rememberStoppedMembers(state, memory.members, now)
  return [
    ...duplicateLeadAlertsOf(state),
    ...startFailedAlertsOf(state),
    ...memberAlertsOf(state, memory, now),
    ...readyToMergeAlertsOf(state, memory.queuedHeads),
    ...undeliveredMailAlertsOf(state, now),
    ...prCapAlertsOf(state),
    ...leadWaitAlertsOf(
      state.inboxes?.find((inbox) => inbox.key === 'lead')?.waiting ?? [],
      state.lead?.replyAlertMinutes ?? GAME_LEAD_REPLY_ALERT_MINUTES,
      now
    ),
    ...queueAlertsOf(state, memory, now)
  ]
}

/** For each told `held` key, the subject and state it was told at (ORCA-1740). */
export type GameLeadTold = Map<string, { subject: string; state: string }>

/**
 * The alerts not printed yet; a cleared alert is forgotten so it prints again when it returns,
 * unless it is `held` and its subject is still at the state it was told at (`told`, `states`).
 */
export function newGameLeadAlertsOf(
  alerts: readonly GameLeadAlert[],
  printed: Set<string>,
  told: GameLeadTold = new Map(),
  states: ReadonlyMap<string, string> = new Map()
): GameLeadAlert[] {
  const holding = new Set(alerts.map((one) => one.key))
  for (const key of told.keys()) {
    if (!printed.has(key)) {
      told.delete(key)
    }
  }
  for (const key of printed) {
    const was = told.get(key)
    if (holding.has(key) || (was && states.get(was.subject) === was.state)) {
      continue
    }
    printed.delete(key)
    told.delete(key)
  }
  const fresh = alerts.filter((one) => !printed.has(one.key))
  for (const one of fresh) {
    printed.add(one.key)
    const subject = one.held ? one.subjects?.[0] : undefined
    const state = subject === undefined ? undefined : states.get(subject)
    if (subject !== undefined && state !== undefined) {
      told.set(one.key, { subject, state })
    }
  }
  // Why held, not printed: a quiet key in the cursor keeps the same alert from returning after a restart.
  return fresh.filter((one) => !one.quiet)
}
