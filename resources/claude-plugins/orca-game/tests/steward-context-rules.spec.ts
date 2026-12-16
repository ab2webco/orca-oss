import { describe, expect, it } from 'vitest'

import {
  ceilingOf,
  CONTEXT_STEWARD_DEFAULT,
  contextBoundaryOf,
  contextMomentOf,
  contextMoveOf,
  contextStatusOf,
  contextStewardConfigOf
} from '../hooks/steward-context-rules'

const bash = (command: string, isError = false) => ({ tool: 'Bash', command, isError })
const ACTIVE = CONTEXT_STEWARD_DEFAULT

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
  const move = (tokens: number | null, extra: Partial<Parameters<typeof contextMoveOf>[0]> = {}) =>
    contextMoveOf({
      config: ACTIVE,
      tokens,
      window: 400_000,
      moment: 'task-boundary',
      isJudgeAllowed: true,
      ...extra
    })

  it('asks Haiku at a moment past the floor, and never below it', () => {
    expect(move(59_999)).toEqual({ act: 'none' })
    expect(move(60_000)).toEqual({ act: 'ask', moment: 'task-boundary' })
    expect(move(200_000, { moment: 'cold-cache' })).toEqual({ act: 'ask', moment: 'cold-cache' })
  })

  it('asks nothing without a moment, with the judge off or over budget', () => {
    expect(move(200_000, { moment: null })).toEqual({ act: 'none' })
    expect(move(200_000, { config: { ...ACTIVE, judge: 'off' } })).toEqual({ act: 'none' })
    expect(move(200_000, { isJudgeAllowed: false })).toEqual({ act: 'none' })
  })

  it('compacts past the ceiling with or without a moment, a judge or a budget', () => {
    expect(move(249_999, { moment: null })).toEqual({ act: 'none' })
    expect(move(250_000, { moment: null })).toEqual({ act: 'ceiling' })
    expect(move(250_000, { config: { ...ACTIVE, judge: 'off' }, isJudgeAllowed: false })).toEqual({
      act: 'ceiling'
    })
  })

  it('does nothing off or with no reading', () => {
    expect(move(300_000, { config: { ...ACTIVE, mode: 'off' } })).toEqual({ act: 'none' })
    expect(move(null)).toEqual({ act: 'none' })
  })
})

describe('ceilingOf', () => {
  it("keeps the account's ceiling under 80% of the compaction window", () => {
    expect(ceilingOf(ACTIVE, 400_000)).toBe(250_000)
    expect(ceilingOf(ACTIVE, 300_000)).toBe(240_000)
    expect(ceilingOf(ACTIVE, 0)).toBe(250_000)
  })
})

describe('contextMomentOf', () => {
  const base = {
    role: 'member' as const,
    boundary: null,
    tokens: 150_000,
    phase: 'implement',
    lastPhase: 'implement',
    isLeadWatching: false,
    leadIdleAskedAt: null
  }

  it('names a closed task first', () => {
    expect(contextMomentOf({ ...base, boundary: 'worker-done', lastPhase: 'map' })).toEqual({
      moment: 'task-boundary',
      boundary: 'worker-done'
    })
  })

  it('names a change of phase, never the first phase seen', () => {
    expect(contextMomentOf({ ...base, lastPhase: 'map' })).toEqual({
      moment: 'phase-change',
      boundary: null
    })
    expect(contextMomentOf({ ...base, lastPhase: null })).toBeNull()
    expect(contextMomentOf(base)).toBeNull()
  })

  it("takes the lead's turn that ends idle on its watch, once its context grew again", () => {
    const lead = { ...base, role: 'lead' as const, isLeadWatching: true }
    expect(contextMomentOf(lead)).toEqual({ moment: 'task-boundary', boundary: 'lead-idle' })
    expect(contextMomentOf({ ...lead, leadIdleAskedAt: 140_000 })).toBeNull()
    expect(contextMomentOf({ ...lead, leadIdleAskedAt: 130_000 })).toEqual({
      moment: 'task-boundary',
      boundary: 'lead-idle'
    })
    expect(contextMomentOf({ ...lead, isLeadWatching: false })).toBeNull()
    expect(contextMomentOf({ ...base, isLeadWatching: true })).toBeNull()
  })
})

describe('contextStewardConfigOf', () => {
  it("reads the account's mode, judge, ceiling and floor, and falls back on a bad value", () => {
    expect(
      contextStewardConfigOf({
        contextSteward: 'measure',
        contextJudge: 'off',
        contextCeilingK: 200,
        contextFloorK: 80
      })
    ).toEqual({ mode: 'measure', judge: 'off', ceilingTokens: 200_000, floorTokens: 80_000 })
    expect(contextStewardConfigOf({})).toEqual(CONTEXT_STEWARD_DEFAULT)
    expect(
      contextStewardConfigOf({ contextSteward: 'on', contextJudge: 'gpt', contextCeilingK: 5 })
    ).toEqual(CONTEXT_STEWARD_DEFAULT)
  })

  it('never puts the floor over the ceiling', () => {
    expect(contextStewardConfigOf({ contextCeilingK: 100, contextFloorK: 300 }).floorTokens).toBe(
      100_000
    )
  })
})

describe('contextStatusOf', () => {
  it('says the decision and why, in Spanish too', () => {
    const done = { kind: 'compacted', before: 140_400, after: 12_000 } as const
    expect(contextStatusOf(done, 'task-boundary', 'en', 'PR open')).toBe(
      'context 140k → 12k (task closed: PR open)'
    )
    expect(contextStatusOf(done, 'ceiling', 'es')).toBe('context 140k → 12k (techo de seguridad)')
    const waited = { kind: 'waited', before: 180_000, ceiling: 250_000 } as const
    expect(contextStatusOf(waited, 'phase-change', 'en', 'still testing')).toBe(
      'context 180k (phase changed; Haiku: wait: still testing; ceiling 250k)'
    )
    expect(contextStatusOf({ kind: 'measured', before: 830_000 }, 'cold-cache', 'en')).toBe(
      'context 830k (cache cold; measure mode: would compact)'
    )
  })
})
