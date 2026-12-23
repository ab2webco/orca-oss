import type { CommandHandler } from '../dispatch'
import type { RuntimeClient } from '../runtime-client'
import {
  emptyGameLeadAlertMemory,
  gameLeadAlertsOf,
  type GameLeadAlertMemory
} from '../../shared/orchestrator-game-lead-alerts'
import { queueLeftOf } from '../../shared/orchestrator-game-queue-alerts'
import { gameLeadSubjectStatesOf } from '../../shared/orchestrator-game-lead-subjects'
import type { GameQueueDeparture } from '../../shared/orchestrator-game-queue-departure'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'
import { readCallerGameState } from './orchestrator-game-board-call'
import { gameAutoReviewTick, type GameAutoReviewTarget } from './orchestrator-game-auto-review'
import { startGameReview } from './orchestrator-game-review'
import { gameCodexReviewDepsOf, startGameCodexReview } from './orchestrator-game-codex-review'
import {
  forgetUnquietedAlerts,
  freshLeadAlertsOf,
  LEAD_WATCH_SETTLE_MS,
  readLeadSettles,
  readLeadWatchCursor,
  realLeadWatchDeps,
  settledLeadAlertsOf,
  sweepAlertsOf,
  watchLeadFleet,
  type LeadWatchCursor,
  type LeadWatchDeps
} from './orchestrator-game-lead-watch'
import {
  flushingLeadReportDeps,
  flushStdout,
  watchLeadReports
} from './orchestrator-game-lead-reports'
import { gameLeadCliOf } from './orchestrator-game-lead-pane'
import {
  actOnCompactionLimit,
  compactionLimitAlertsOf,
  freshLeadAnswerOf,
  isCompactionLimitAlert
} from './orchestrator-game-compaction-limit'

type GameFleetWait = { version: number; changed: boolean }

const WAIT_MS = 25_000
// Why the grace: the socket must outlast the host's own wait, or a quiet fleet reads as a dead Orca.
const SOCKET_GRACE_MS = 10_000
// Why a minute: queue and PR state come from the host's 90 s cache; reading faster spends nothing but sees nothing new.
const LEAD_READ_MS = 60_000

type FleetTick = (changed: boolean, connected: boolean) => Promise<void>

// Why it never returns: the orca-game mod streams it for the session and restarts it when it dies.
async function watchFleet(client: RuntimeClient): Promise<never> {
  let since = (await client.call<GameFleetWait>('game.fleetWait', {})).result.version
  console.log(`ready ${since}`)
  for (;;) {
    const { result } = await client.call<GameFleetWait>(
      'game.fleetWait',
      { since, timeoutMs: WAIT_MS },
      { timeoutMs: WAIT_MS + SOCKET_GRACE_MS }
    )
    if (result.changed) {
      console.log(`fleet ${result.version}`)
    }
    since = result.version
  }
}

// Why a fresh read: the cached PR state can still say open after the queue merged it (ORCA-1273).
async function readQueueDepartures(
  client: RuntimeClient,
  state: OrchestratorGameState,
  memory: GameLeadAlertMemory
): Promise<void> {
  for (const left of queueLeftOf(state, memory)) {
    const departure = await client
      .call<GameQueueDeparture | null>('game.queueDeparture', {
        worktreeId: process.env.ORCA_WORKTREE_ID,
        terminalHandle: process.env.ORCA_TERMINAL_HANDLE,
        number: Number(left.id.replace('#', ''))
      })
      .then(({ result }) => result)
      // Why: an older host has no such method, so the line stays the cautious one.
      .catch(() => null)
    if (departure) {
      memory.departures.set(left.id, departure)
    }
  }
}

type AutoReview = (state: OrchestratorGameState) => Promise<string[]>

/** The lead's watch: one line per new condition to act on, from the same cached state the band reads. */
function leadTick(
  client: RuntimeClient,
  autoReview: AutoReview,
  cursor: LeadWatchCursor,
  deps: LeadWatchDeps,
  key: string | undefined
): FleetTick {
  const memory = emptyGameLeadAlertMemory()
  memory.members.stopped = cursor.stopped
  const quietKeys = cursor.quiet
  // Why in memory: a restarted watch loses it, and its first line already told the lead to rotate on a yes.
  let freshLeadQuestion: string | null = null
  let readAt = Number.NEGATIVE_INFINITY
  let settleUntil = Number.NEGATIVE_INFINITY
  return async (changed, connected) => {
    const now = deps.now()
    if (connected) {
      settleUntil = now + LEAD_WATCH_SETTLE_MS
    }
    if (!changed && now - readAt < LEAD_READ_MS) {
      return
    }
    readAt = now
    // Why settle: a missed read only delays an alert; the next tick reads again.
    const state = await readCallerGameState(client).catch(() => null)
    if (state === null) {
      return
    }
    await readQueueDepartures(client, state.result, memory)
    // Why first: it updates the members the sweep alerts read.
    const leadAlerts = gameLeadAlertsOf(state.result, memory, now)
    const states = gameLeadSubjectStatesOf(state.result, now)
    const alerts = settledLeadAlertsOf(
      [
        ...leadAlerts,
        ...sweepAlertsOf(state.result, memory.members.stopped, now),
        ...compactionLimitAlertsOf(state.result, cursor.printed)
      ],
      await readLeadSettles(client, key),
      states
    )
    forgetUnquietedAlerts(alerts, cursor.printed, quietKeys)
    const fresh = freshLeadAlertsOf(alerts, cursor.printed, now < settleUntil, cursor.told, states)
    for (const alert of fresh) {
      if (!isCompactionLimitAlert(alert)) {
        deps.print(`alert ${alert.line}`)
        continue
      }
      const action = await actOnCompactionLimit(client, state.result, alert)
      freshLeadQuestion = action.question
      deps.print(`alert ${action.line}`)
    }
    // Why settle: an unread answer is read again on the next tick.
    const answered = freshLeadQuestion
      ? await freshLeadAnswerOf(client, freshLeadQuestion).catch(() => null)
      : null
    if (answered !== null) {
      freshLeadQuestion = null
      if (answered) {
        deps.print(`alert ${answered}`)
      }
    }
    await cursor.save()
    // Why settle: a failed start must not end the watch; the next read tries the claim again.
    for (const line of await autoReview(state.result).catch(() => [])) {
      deps.print(`alert ${line}`)
    }
  }
}

const startReviewOf =
  (client: RuntimeClient, cwd: string) =>
  async (one: GameAutoReviewTarget): Promise<{ where: string }> => {
    // Why the number: a ticket names every open PR of its member, and autoReview claimed this one.
    const { reviewed } = await startGameReview({
      client,
      cwd,
      flags: new Map([['target', String(one.number)]])
    })
    return reviewed
  }

const startSecondReviewOf =
  (client: RuntimeClient, cwd: string) =>
  async (one: GameAutoReviewTarget): Promise<{ where: string; single: string | null } | null> => {
    const flags = new Map([['target', String(one.number)]])
    const out = await startGameCodexReview({ client, cwd, flags }, gameCodexReviewDepsOf(), true)
    return out.kind === 'unrisky'
      ? null
      : {
          where: out.reviewed.where,
          single: out.kind === 'single' ? out.why : null
        }
  }

/** The lead's watch: through a lost runtime, and never repeating an alert the lead was told (ORCA-1338). */
export async function watchAsLead(
  client: RuntimeClient,
  autoReview: AutoReview,
  deps: LeadWatchDeps = realLeadWatchDeps
): Promise<never> {
  const key = process.env.ORCA_PANE_KEY || process.env.ORCA_TERMINAL_HANDLE || undefined
  const cursor = await readLeadWatchCursor(client, key)
  return watchLeadFleet(client, leadTick(client, autoReview, cursor, deps, key), deps)
}

export const ORCHESTRATOR_GAME_WATCH_HANDLERS: Record<string, CommandHandler> = {
  'game watch': async ({ client, flags, cwd }) => {
    if (flags.get('lead') !== true) {
      return watchFleet(client)
    }
    // Why one race: either loop ending ends the watch, so the lead's Monitor ends and the lead re-arms it.
    const watch = Promise.race([
      watchAsLead(
        client,
        gameAutoReviewTick(client, startReviewOf(client, cwd), startSecondReviewOf(client, cwd))
      ),
      watchLeadReports(
        client,
        {
          terminal: process.env.ORCA_TERMINAL_HANDLE || undefined,
          paneKey: process.env.ORCA_PANE_KEY || undefined,
          cli: gameLeadCliOf(process.env),
          // Why env, not a flag: an older CLI ignores it, where an unknown flag would end the watch.
          ticks: process.env.ORCA_GAME_WATCH_TICKS === '1'
        },
        flushingLeadReportDeps(realLeadWatchDeps)
      )
    ])
    return watch.catch(async (error: unknown) => {
      // Why exit: the loop that lost the race keeps polling, so the process would outlive the watch (ORCA-1554).
      await flushStdout().catch(() => undefined)
      process.exit(1)
      throw error
    })
  }
}
