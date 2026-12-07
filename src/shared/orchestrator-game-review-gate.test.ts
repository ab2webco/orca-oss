import { describe, expect, it } from 'vitest'
import {
  GAME_REVIEW_RECORDS_KEPT,
  gameReviewGateOf,
  withGameReviewGates,
  withGameReviewRecord,
  type GameReviewRecord
} from './orchestrator-game-review-gate'
import type { GameReview, OrchestratorGameState } from './orchestrator-game-state'

const URL = 'https://github.com/org/repo/pull/7'
const HEAD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
const NEXT = 'ffffeeee5f60718293a4b5c6d7e8f9012345678'
const COUNTS = { actOn: 0, consider: 1, noted: 2, dismissed: 0 }

const record = (patch: Partial<GameReviewRecord> = {}): GameReviewRecord => ({
  url: URL,
  headSha: HEAD,
  dispatchId: 'ctx_reviewer',
  startedAt: '2026-12-01T10:00:00.000Z',
  ...patch
})

describe('gameReviewGateOf', () => {
  it('reads none, running, findings and clean at the current head', () => {
    const at = { url: URL, headSha: HEAD }
    expect(gameReviewGateOf([], at)).toBe('none')
    expect(gameReviewGateOf([record()], at)).toBe('running')
    expect(gameReviewGateOf([record({ verdict: 'findings', counts: COUNTS })], at)).toBe('findings')
    expect(gameReviewGateOf([record({ verdict: 'clean', counts: COUNTS })], at)).toBe('clean')
  })

  it('reads none after a new head lands on a clean verdict', () => {
    const clean = [record({ verdict: 'clean', counts: COUNTS })]
    expect(gameReviewGateOf(clean, { url: URL, headSha: NEXT })).toBe('none')
  })

  it('opens a Codex findings verdict once a triage rejects or defers every finding at that head (ORCA-1600)', () => {
    const at = { url: URL, headSha: HEAD }
    const findings = record({ reviewer: 'codex', verdict: 'findings', counts: COUNTS })
    const triage = (decisions: ('accept' | 'reject' | 'defer')[]) => ({
      at: '2026-12-01T11:00:00.000Z',
      findings: decisions.map((decision, index) => ({
        id: `F${index + 1}`,
        decision,
        reason: 'why'
      }))
    })
    expect(
      gameReviewGateOf([{ ...findings, triage: triage(['reject', 'defer', 'reject']) }], at)
    ).toBe('clean')
    expect(
      gameReviewGateOf([{ ...findings, triage: triage(['reject', 'accept', 'reject']) }], at)
    ).toBe('findings')
    expect(gameReviewGateOf([{ ...findings, triage: triage(['reject']) }], at)).toBe('findings')
    // Why: the triage binds to its head, so a push leaves the PR unreviewed.
    expect(
      gameReviewGateOf([{ ...findings, triage: triage(['reject', 'defer', 'reject']) }], {
        url: URL,
        headSha: NEXT
      })
    ).toBe('none')
  })

  it('reads none when the current head is unknown', () => {
    expect(gameReviewGateOf([record({ verdict: 'clean' })], { url: URL })).toBe('none')
  })

  it('matches the short sha a reviewer reports and a copied URL with a slash or fragment', () => {
    const short = [record({ url: `${URL}/#files`, headSha: HEAD.slice(0, 10), verdict: 'clean' })]
    expect(gameReviewGateOf(short, { url: URL.toUpperCase(), headSha: HEAD })).toBe('clean')
    const tooShort = [record({ headSha: HEAD.slice(0, 6), verdict: 'clean' })]
    expect(gameReviewGateOf(tooShort, { url: URL, headSha: HEAD })).toBe('none')
  })

  it('keys a GitLab MR by its own URL', () => {
    const mr = 'https://gitlab.com/group/project/-/merge_requests/12'
    const records = [record({ url: mr, verdict: 'findings' })]
    expect(gameReviewGateOf(records, { url: mr, headSha: HEAD })).toBe('findings')
    expect(gameReviewGateOf(records, { url: URL, headSha: HEAD })).toBe('none')
  })

  it('lets an open finding outweigh a running reviewer, and a running one a clean one', () => {
    const at = { url: URL, headSha: HEAD }
    const clean = record({ dispatchId: 'ctx_a', verdict: 'clean' })
    const running = record({ dispatchId: 'ctx_b' })
    const findings = record({ dispatchId: 'ctx_c', verdict: 'findings' })
    expect(gameReviewGateOf([clean, running], at)).toBe('running')
    expect(gameReviewGateOf([clean, running, findings], at)).toBe('findings')
  })
})

describe('withGameReviewRecord', () => {
  it('replaces the same dispatch on the same PR and keeps the newest records', () => {
    const verdict = record({ verdict: 'clean', counts: COUNTS })
    expect(withGameReviewRecord([record()], verdict)).toEqual([verdict])
    const many = Array.from({ length: GAME_REVIEW_RECORDS_KEPT }, (_, index) =>
      record({ dispatchId: `ctx_${index}` })
    )
    const kept = withGameReviewRecord(many, record({ dispatchId: 'ctx_new' }))
    expect(kept).toHaveLength(GAME_REVIEW_RECORDS_KEPT)
    expect(kept[0]?.dispatchId).toBe('ctx_1')
    expect(kept.at(-1)?.dispatchId).toBe('ctx_new')
  })
})

describe('withGameReviewGates', () => {
  const review = (url: string, headSha?: string): GameReview => ({
    provider: 'github',
    number: 7,
    title: 'PR',
    url,
    state: 'open',
    ci: 'success',
    ...(headSha ? { headSha } : {})
  })
  const state = (role: 'lead' | 'member') =>
    ({
      role,
      review: review('https://github.com/org/repo/pull/1', HEAD),
      agents: [
        { paneKey: 'member', review: review(URL, HEAD) },
        { paneKey: 'stale', review: review(URL, NEXT) },
        { paneKey: 'lead-row' }
      ]
    }) as unknown as OrchestratorGameState

  it("gates every PR in a lead's state", () => {
    const gated = withGameReviewGates(state('lead'), [record({ verdict: 'clean' })])
    expect(gated.review?.gate).toBe('none')
    expect(gated.agents.map((agent) => agent.review?.gate)).toEqual(['clean', 'none', undefined])
  })

  it("leaves a member's state without a gate", () => {
    const member = state('member')
    expect(withGameReviewGates(member, [record({ verdict: 'clean' })])).toBe(member)
  })
})
