import { describe, expect, it } from 'vitest'
import {
  GameProofRecordSchema,
  formatGameRedCheck,
  gameRedCheckAt,
  gameRedCheckSummaryOf,
  withGameRedCheck,
  withGameRedChecks,
  type GameProofRecord,
  type GameRedCheckRecord
} from './orchestrator-game-red-check'
import type { GameReview, OrchestratorGameState } from './orchestrator-game-state'

const URL = 'https://github.com/o/r/pull/7'
const HEAD = 'a'.repeat(40)

function proofOf(tests: GameProofRecord['tests'], overrides: Partial<GameProofRecord> = {}) {
  return GameProofRecordSchema.parse({
    version: 1,
    pr: 7,
    headSha: HEAD,
    mergeBase: 'b'.repeat(40),
    enforced: false,
    verdict: { ok: true, reason: 'Report only, not a fix PR: …' },
    redOnBase: 0,
    flagged: false,
    files: [],
    tests,
    e2e: [],
    ...overrides
  })
}

function recordOf(
  overrides: Partial<GameRedCheckRecord> = {},
  summary: Partial<GameRedCheckRecord['summary']> = {}
): GameRedCheckRecord {
  return {
    url: URL,
    headSha: HEAD,
    runId: 1,
    checkedAt: '2026-12-06T00:00:00.000Z',
    summary: { redOnBase: 5, tests: 13, flagged: false, enforced: true, ...summary },
    ...overrides
  }
}

const review = (overrides: Partial<GameReview> = {}): GameReview => ({
  provider: 'github',
  number: 7,
  title: 'feat: x',
  url: URL,
  state: 'open',
  ci: 'success',
  headSha: HEAD,
  ready: { verdict: 'ready', why: 'PR #7 ready to merge: CI green, no review required' },
  ...overrides
})

const leadState = (one: GameReview) =>
  ({ role: 'lead', agents: [{ review: one }] }) as unknown as OrchestratorGameState

describe('game red check', () => {
  it('counts the tests red on the base, a file that did not load included', () => {
    const proof = proofOf([
      { path: 'a.test.ts', name: 'one', head: 'pass', base: 'fail' },
      { path: 'b.test.ts', name: 'two', head: 'pass', base: 'unloaded' },
      { path: 'a.test.ts', name: 'three', head: 'pass', base: 'pass' },
      { path: 'a.test.ts', name: 'four', head: 'skip', base: 'fail' }
    ])
    expect(gameRedCheckSummaryOf(proof)).toEqual({
      redOnBase: 2,
      tests: 4,
      flagged: false,
      enforced: false
    })
  })

  // Why: the verdict is bound to the head CI ran on, so a push must reset it.
  it('answers only for the PR head it was checked at', () => {
    const records = [recordOf()]
    expect(gameRedCheckAt(records, { url: `${URL}/`, headSha: HEAD.slice(0, 7) })).toEqual({
      redOnBase: 5,
      tests: 13,
      flagged: false,
      enforced: true
    })
    expect(gameRedCheckAt(records, { url: URL, headSha: 'c'.repeat(40) })).toBeUndefined()
    expect(gameRedCheckAt(records, { url: URL })).toBeUndefined()
  })

  it('keeps one record per PR head, the newest', () => {
    const first = recordOf({ runId: 1 })
    const other = recordOf({ headSha: 'c'.repeat(40) })
    const again = recordOf({ runId: 2 }, { redOnBase: 0, flagged: true })
    expect(withGameRedCheck([first, other], again)).toEqual([other, again])
  })

  it('flags a PR whose new tests all pass on the base where the lead decides to queue it', () => {
    const state = withGameRedChecks(leadState(review()), [
      recordOf({}, { redOnBase: 0, flagged: true, enforced: false })
    ])
    expect(state.agents[0]!.review).toMatchObject({
      redCheck: { redOnBase: 0, tests: 13, flagged: true, enforced: false },
      ready: {
        verdict: 'ready',
        why: 'PR #7 ready to merge: CI green, no review required; red check: no new test fails on the base'
      }
    })
  })

  it('adds the check without a flag when a new test is red on the base, and leaves members alone', () => {
    const records = [recordOf()]
    const state = withGameRedChecks(leadState(review()), records)
    expect(state.agents[0]!.review!.ready!.why).toBe(review().ready!.why)
    expect(state.agents[0]!.review!.redCheck).toMatchObject({ redOnBase: 5, flagged: false })
    const member = { ...leadState(review()), role: 'member' } as OrchestratorGameState
    expect(withGameRedChecks(member, records)).toBe(member)
  })

  it('prints the verdict and the tests red on the base', () => {
    const proof = proofOf(
      [
        { path: 'a.test.ts', name: 'one', head: 'pass', base: 'fail' },
        { path: 'b.test.ts', name: 'two', head: 'pass', base: 'unloaded' }
      ],
      { verdict: { ok: true, reason: 'At least one …' } }
    )
    const lines = formatGameRedCheck({
      url: URL,
      runUrl: 'https://github.com/o/r/actions/runs/9',
      summary: { redOnBase: 2, tests: 40, flagged: false, enforced: false },
      proof
    })
    expect(lines).toEqual([
      `${URL} at aaaaaaaaaa, base bbbbbbbbbb (https://github.com/o/r/actions/runs/9)`,
      '2 of 40 test(s) fail on the base and pass on the head.',
      'CI verdict: At least one …',
      '  a.test.ts › one',
      '  b.test.ts › two (did not load)'
    ])
    const flagged = formatGameRedCheck({
      url: URL,
      runUrl: 'r',
      summary: { redOnBase: 0, tests: 3, flagged: true, enforced: true },
      proof: proofOf([], { flagged: true, enforced: true })
    })
    expect(flagged[2]).toBe(
      'FLAGGED: no new or changed test fails on the base; this fix PR fails CI.'
    )
  })
})
