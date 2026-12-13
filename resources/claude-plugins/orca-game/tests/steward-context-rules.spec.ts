import { describe, expect, it } from 'vitest'

import {
  CONTEXT_STEWARD_DEFAULT,
  contextBoundaryOf,
  contextMoveOf,
  contextStatusOf,
  contextStewardConfigOf
} from '../hooks/steward-context-rules'

const bash = (command: string, isError = false) => ({ tool: 'Bash', command, isError })
const ACTIVE = { mode: 'active', thresholdTokens: 120_000 } as const

describe('contextBoundaryOf', () => {
  it('names the reports and the PR that close a task', () => {
    expect(
      contextBoundaryOf(
        bash("orca orchestration send --from t --type worker_done --body 'x' --task-id a")
      )
    ).toBe('worker-done')
    expect(contextBoundaryOf(bash('orca orchestration send --type=merge_ready --subject x'))).toBe(
      'merge-ready'
    )
    expect(contextBoundaryOf(bash('gh pr create --title x --body-file b.md'))).toBe('pr-opened')
  })

  it('ignores a failed call, another tool and a heartbeat', () => {
    expect(contextBoundaryOf(bash('gh pr create --fill', true))).toBeNull()
    expect(contextBoundaryOf({ tool: 'Read', isError: false })).toBeNull()
    expect(contextBoundaryOf(bash('orca orchestration send --type heartbeat'))).toBeNull()
    expect(contextBoundaryOf(bash('gh pr view 12'))).toBeNull()
  })
})

describe('contextMoveOf', () => {
  it('compacts a closed task past the threshold, and only past it', () => {
    const at = (tokens: number) =>
      contextMoveOf({ config: ACTIVE, tokens, window: 1_000_000, boundary: 'worker-done' }).act
    expect(at(119_999)).toBe('none')
    expect(at(120_000)).toBe('compact')
  })

  it('never compacts mid-task below the hard limit, and always past it', () => {
    const at = (tokens: number) =>
      contextMoveOf({ config: ACTIVE, tokens, window: 200_000, boundary: null })
    expect(at(159_999).act).toBe('none')
    expect(at(160_000)).toEqual({ act: 'compact', why: 'hard-limit', boundary: null })
  })

  it('measures instead in measure mode, and does nothing off or with no reading', () => {
    const input = { tokens: 300_000, window: 1_000_000, boundary: 'pr-opened' } as const
    expect(contextMoveOf({ ...input, config: { ...ACTIVE, mode: 'measure' } }).act).toBe('measure')
    expect(contextMoveOf({ ...input, config: { ...ACTIVE, mode: 'off' } }).act).toBe('none')
    expect(contextMoveOf({ ...input, tokens: null, config: ACTIVE }).act).toBe('none')
  })
})

describe('contextStewardConfigOf', () => {
  it("reads the account's mode and threshold, and falls back on a bad value", () => {
    expect(contextStewardConfigOf({ contextSteward: 'active', contextThresholdK: 150 })).toEqual({
      mode: 'active',
      thresholdTokens: 150_000
    })
    expect(contextStewardConfigOf({})).toEqual({ mode: 'active', thresholdTokens: 120_000 })
    expect(contextStewardConfigOf({ contextSteward: 'on', contextThresholdK: 5 })).toEqual(
      CONTEXT_STEWARD_DEFAULT
    )
  })
})

describe('contextStatusOf', () => {
  it("draws Jev's line, in Spanish too", () => {
    const done = { kind: 'compacted', before: 140_400, after: 12_000 } as const
    expect(contextStatusOf(done, 'task-closed', 'en')).toBe('context 140k → 12k (task closed)')
    expect(contextStatusOf(done, 'task-closed', 'es')).toBe('context 140k → 12k (tarea cerrada)')
    expect(contextStatusOf({ kind: 'measured', before: 830_000 }, 'hard-limit', 'en')).toBe(
      'context 830k (context past 80%; measure mode: would compact)'
    )
  })
})
