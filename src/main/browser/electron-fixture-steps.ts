import { existsSync, readFileSync } from 'node:fs'
import type { SpawnSyncReturns } from 'node:child_process'

type FixtureStep = { step: string; ms: number }
type FixtureStepState = { step?: string; steps?: FixtureStep[]; error?: string }

/**
 * Source for an Electron fixture's main script. `mark(step)` records the step and its ms since
 * Electron's process started in the result file, so a fixture the spawn timeout kills still
 * says where it was waiting (ORCA-761). `writeFixtureStep(extra)` writes the same state plus
 * `extra`, for the fixture's own watchdog and its error handler.
 */
export function fixtureStepMarkerSource(resultPath: string): string {
  return `
let currentStep = 'starting'
const fixtureSteps = []
const writeFixtureStep = (extra) => require('node:fs').writeFileSync(
  ${JSON.stringify(resultPath)},
  JSON.stringify({ step: currentStep, steps: fixtureSteps, ...extra })
)
const mark = (step) => {
  currentStep = step
  fixtureSteps.push({ step, ms: Math.round(performance.now()) })
  writeFixtureStep()
}
mark('starting')
`
}

function readStepState(raw: string): FixtureStepState {
  try {
    return JSON.parse(raw) as FixtureStepState
  } catch {
    return {}
  }
}

function describeFixtureFailure(
  run: SpawnSyncReturns<string>,
  raw: string | null,
  elapsedMs: number
): string {
  const state = raw === null ? {} : readStepState(raw)
  const how = run.error
    ? `${run.error.message} after ${elapsedMs} ms`
    : `exited with status ${run.status} (signal ${run.signal}) after ${elapsedMs} ms`
  const steps = state.steps?.map(({ step, ms }) => `${step} ${ms}`).join(', ')
  return [
    `Electron fixture did not finish: ${how}`,
    `last step: ${state.step ?? (raw === null ? 'none, no result file' : 'unreadable result file')}`,
    `steps (ms since Electron started): ${steps || 'none'}`,
    ...(state.error ? [`error: ${state.error}`] : []),
    `stdout: ${run.stdout ?? ''}`,
    `stderr: ${run.stderr ?? ''}`
  ].join('\n')
}

export function readFixtureResult<T>(
  run: SpawnSyncReturns<string>,
  resultPath: string,
  elapsedMs: number
): T {
  const raw = existsSync(resultPath) ? readFileSync(resultPath, 'utf8') : null
  if (run.error || run.status !== 0 || raw === null) {
    throw new Error(describeFixtureFailure(run, raw, elapsedMs))
  }
  return JSON.parse(raw) as T
}
