import { GAME_PLAN_PHASES, type GamePlanPhaseName } from './orchestrator-game-effort-plan'
import { gameStewardReworksOf, type GameStewardOutcome } from './orchestrator-game-steward-outcome'
import {
  gameStewardRunsOf,
  type GameStewardLogDecision,
  type GameStewardRun
} from './orchestrator-game-steward-runs'
import { gameStewardSavingsOf, type GameStewardUsageTotal } from './orchestrator-game-steward-usage'

// A project's steward outcome summary (ORCA-1605): what each phase cost against the launch model,
// and how often a run was followed by rework, lowered or not. Rework counts only settled tickets.

export type GameStewardTicketLog = {
  ticket: string
  entries: GameStewardLogDecision[]
  outcomes: GameStewardOutcome[]
}

/** Runs and the ones followed by rework; a run is lowered when its model or its effort was. */
export type GameStewardReworkCount = { runs: number; reworked: number }

export type GameStewardPhaseSummary = {
  phase: GamePlanPhaseName
  lowered: GameStewardReworkCount
  kept: GameStewardReworkCount
  cost: GameStewardUsageTotal | null
}

export type GameStewardProjectSummary = {
  tickets: number
  /** Tickets whose PR merged or closed: only their runs count toward rework. */
  settled: number
  /** The first and last decision's time across the project, ms. */
  from: number | null
  to: number | null
  isPaid: boolean
  total: GameStewardUsageTotal | null
  phases: GameStewardPhaseSummary[]
}

/** A ticket's runs with their rework; settled once the latest snapshot of each of its PRs is merged or closed. */
export function gameStewardTicketRunsOf(log: GameStewardTicketLog): {
  runs: GameStewardRun[]
  settled: boolean
} {
  const latest = new Map(log.outcomes.toSorted((a, b) => a.at - b.at).map((one) => [one.url, one]))
  const settled =
    latest.size > 0 &&
    [...latest.values()].every((one) => one.state === 'merged' || one.state === 'closed')
  return { runs: gameStewardRunsOf(log.entries, gameStewardReworksOf(log.outcomes)), settled }
}

const ZERO = (): GameStewardReworkCount => ({ runs: 0, reworked: 0 })

export function gameStewardProjectSummaryOf(
  logs: readonly GameStewardTicketLog[]
): GameStewardProjectSummary {
  const entries = logs.flatMap((one) => one.entries)
  const savings = gameStewardSavingsOf(entries)
  const counts = new Map(
    GAME_PLAN_PHASES.map((phase) => [phase, { lowered: ZERO(), kept: ZERO() }])
  )
  let settled = 0
  for (const log of logs) {
    const ticket = gameStewardTicketRunsOf(log)
    if (!ticket.settled) {
      continue
    }
    settled += 1
    for (const run of ticket.runs) {
      const count = counts.get(run.phase)!
      const side = run.lowered.model || run.lowered.effort ? count.lowered : count.kept
      side.runs += 1
      side.reworked += run.reworks.length > 0 ? 1 : 0
    }
  }
  const times = entries.map((one) => one.at)
  return {
    tickets: logs.length,
    settled,
    from: times.length > 0 ? Math.min(...times) : null,
    to: times.length > 0 ? Math.max(...times) : null,
    isPaid: savings?.isPaid ?? false,
    total: savings?.total ?? null,
    phases: GAME_PLAN_PHASES.flatMap((phase) => {
      const { lowered, kept } = counts.get(phase)!
      const spent = savings?.phases.find((one) => one.phase === phase)
      const cost = spent
        ? {
            input: spent.input,
            output: spent.output,
            cacheRead: spent.cacheRead,
            cacheWrite: spent.cacheWrite,
            usd: spent.usd,
            baselineUsd: spent.baselineUsd
          }
        : null
      return lowered.runs + kept.runs > 0 || cost ? [{ phase, lowered, kept, cost }] : []
    })
  }
}
