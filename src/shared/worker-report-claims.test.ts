import { describe, expect, it } from 'vitest'
import {
  claimBasisOf,
  formatWorkerReportClaims,
  hasConcreteEvidence,
  workerReportClaimsOf
} from './worker-report-claims'

const resultOf = (outcome: string, verification: unknown) =>
  JSON.stringify({ provenance: 'worker_report', outcome, envelope: { verification } })

describe('worker report claims (ORCA-1597)', () => {
  it.each([
    [{ level: 'live' }, 'measured'],
    [{ level: 'unit', basis: 'inferred' }, 'measured'],
    [{ level: 'none', basis: 'inferred' }, 'inferred'],
    [{ level: 'none', basis: 'guess' }, 'guess'],
    // Why guess: an unlabeled claim nobody checked is the weakest class, never inferred.
    [{ level: 'none' }, 'guess']
  ])('reads %j as %s', (entry, basis) => {
    expect(claimBasisOf(entry)).toBe(basis)
  })

  it.each([
    ['CLI exit 0', true],
    ['https://github.com/o/r/pull/1', true],
    ['report.md', true],
    ['vitest', true],
    ['it works', false],
    ['the check is green', false],
    ['make sure it is ready to go', false]
  ])('evidence %j is concrete: %s', (evidence, concrete) => {
    expect(hasConcreteEvidence(evidence)).toBe(concrete)
  })

  it('splits a settled report into its measured count and its labeled unverified claims', () => {
    const claims = workerReportClaimsOf(
      resultOf('failed', [
        { claim: 'migration runs', evidence: 'npm test', level: 'unit' },
        { claim: 'cause is the cache', evidence: 'a.ts:3', level: 'none', basis: 'inferred' },
        { claim: 'Windows is fine', evidence: '', level: 'none' }
      ])
    )
    expect(claims).toEqual({
      outcome: 'failed',
      measured: 1,
      unverified: [
        { claim: 'cause is the cache', basis: 'inferred' },
        { claim: 'Windows is fine', basis: 'guess' }
      ]
    })
  })

  it('reads no claims from a result without an envelope, or one that is not JSON', () => {
    expect(
      workerReportClaimsOf(JSON.stringify({ outcome: 'succeeded', envelope: null }))
    ).toBeNull()
    expect(workerReportClaimsOf('not json')).toBeNull()
    expect(workerReportClaimsOf(null)).toBeNull()
  })

  it('flags a report with no measured claim in its line', () => {
    expect(
      formatWorkerReportClaims({ measured: 0, unverified: [{ claim: 'it works', basis: 'guess' }] })
    ).toBe('no measured claim · unverified: it works (guess)')
    expect(formatWorkerReportClaims({ measured: 2, unverified: [] })).toBe('2 measured')
  })
})
