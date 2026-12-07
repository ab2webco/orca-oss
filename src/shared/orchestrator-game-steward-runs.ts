import { GAME_PLAN_PHASES, type GamePlanPhaseName } from './orchestrator-game-effort-plan'
import type { GameStewardDecision, GameStewardPick } from './orchestrator-game-member-steward'
import type { GameStewardRework } from './orchestrator-game-steward-outcome'
import { effortRankOf, modelRankOf } from './team-panel-steward'

// A ticket's steward log as phase runs: each stretch a member spent in one phase, the pick it ran,
// whether that pick was below the session's launch pick, what it cost, and the rework after it (ORCA-1605).

export type GameStewardLogDecision = GameStewardDecision & {
  session: string | null
}

export type GameStewardRun = {
  session: string | null
  phase: GamePlanPhaseName
  startedAt: number
  /** The pick it ran on last; a held switch is not served, so its pick is the one it kept. */
  pick: GameStewardPick
  /** The session's launch pick: the first decision's `from`. */
  baseline: GameStewardPick
  /** Any pick in the run below the baseline's model, or below its effort when both name one. */
  lowered: { model: boolean; effort: boolean }
  /** Estimated from the usage rows of this phase that later decisions carried; null once one was unpriced. */
  usd: number | null
  baselineUsd: number | null
  reworks: GameStewardRework[]
}

const phaseOf = (phase: string | null): GamePlanPhaseName | null =>
  GAME_PLAN_PHASES.find((one) => one === phase) ?? null

const plus = (a: number | null, b: number | null): number | null =>
  a === null || b === null ? null : a + b

function loweredOf(pick: GameStewardPick, baseline: GameStewardPick): GameStewardRun['lowered'] {
  const [effort, from] = [effortRankOf(pick.effort), effortRankOf(baseline.effort)]
  return {
    model: modelRankOf(pick.model) < modelRankOf(baseline.model),
    effort: effort >= 0 && from >= 0 && effort < from
  }
}

function sessionRunsOf(decisions: readonly GameStewardLogDecision[]): GameStewardRun[] {
  const runs: GameStewardRun[] = []
  const baseline = decisions[0]?.from
  for (const one of decisions) {
    const phase = phaseOf(one.phase)
    if (!baseline || !phase) {
      continue
    }
    const pick = one.applied ? one.to : one.from
    const lowered = loweredOf(pick, baseline)
    const last = runs.at(-1)
    if (last?.phase === phase) {
      last.pick = pick
      last.lowered = {
        model: last.lowered.model || lowered.model,
        effort: last.lowered.effort || lowered.effort
      }
      continue
    }
    runs.push({
      session: one.session,
      phase,
      startedAt: one.at,
      pick,
      baseline,
      lowered,
      usd: 0,
      baselineUsd: 0,
      reworks: []
    })
  }
  // Why strictly before: a decision's usage covers the steps before it, never the run it starts.
  for (const one of decisions) {
    for (const row of one.usage?.rows ?? []) {
      const run = runs.findLast((r) => r.phase === row.phase && r.startedAt < one.at)
      if (run) {
        run.usd = plus(run.usd, row.usd)
        run.baselineUsd = plus(run.baselineUsd, row.baselineUsd)
      }
    }
  }
  return runs
}

/**
 * Every session's runs, oldest first. A rework goes to the runs that started since the rework
 * before it (or, with none, to the latest run before it): the work that led to it.
 */
export function gameStewardRunsOf(
  decisions: readonly GameStewardLogDecision[],
  reworks: readonly GameStewardRework[]
): GameStewardRun[] {
  const bySession = Map.groupBy(
    decisions.toSorted((a, b) => a.at - b.at),
    (one) => one.session
  )
  const runs = [...bySession.values()]
    .flatMap(sessionRunsOf)
    .toSorted((a, b) => a.startedAt - b.startedAt)
  let since = -Infinity
  const sorted = reworks.toSorted((a, b) => a.at - b.at)
  sorted.forEach((rework, index) => {
    const before = runs.filter((run) => run.startedAt <= rework.at)
    const window = before.filter((run) => run.startedAt > since)
    for (const run of window.length > 0 ? window : before.slice(-1)) {
      run.reworks.push(rework)
    }
    if (sorted[index + 1]?.at !== rework.at) {
      since = rework.at
    }
  })
  return runs
}
