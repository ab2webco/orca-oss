import { describe, expect, it } from 'vitest'
import {
  buildProofRecord,
  compareTests,
  formatTestSummary,
  isRedOnBase
} from './fix-pr-proof-record.mjs'
import { judgeProof } from './fix-pr-proof-scope.mjs'

const run = (status, tests) => ({
  status,
  tests: Object.entries(tests).map(([name, testStatus]) => ({ name, status: testStatus }))
})

describe('fix PR proof per-test record', () => {
  it('pairs each head test with its base result', () => {
    const rows = compareTests({
      path: 'a.test.ts',
      head: run('pass', { 'adds two': 'pass', 'keeps one': 'pass', later: 'skip' }),
      base: run('fail', { 'adds two': 'fail', 'keeps one': 'pass', later: 'skip' })
    })
    expect(rows).toEqual([
      { path: 'a.test.ts', name: 'adds two', head: 'pass', base: 'fail' },
      { path: 'a.test.ts', name: 'keeps one', head: 'pass', base: 'pass' },
      { path: 'a.test.ts', name: 'later', head: 'skip', base: 'skip' }
    ])
    expect(rows.filter(isRedOnBase).map((row) => row.name)).toEqual(['adds two'])
  })

  // Why: a test of a module the PR adds cannot even import on the base.
  it('reads every test as unloaded when the base file failed before any test ran', () => {
    const rows = compareTests({
      path: 'a.test.ts',
      head: run('pass', { one: 'pass', two: 'pass' }),
      base: run('fail', {})
    })
    expect(rows.map((row) => row.base)).toEqual(['unloaded', 'unloaded'])
    expect(rows.every(isRedOnBase)).toBe(true)
  })

  it('marks a head test the base run never reported as missing', () => {
    const rows = compareTests({
      path: 'a.test.ts',
      head: run('pass', { 'case 3': 'pass' }),
      base: run('pass', { 'case 2': 'pass' })
    })
    expect(rows).toEqual([{ path: 'a.test.ts', name: 'case 3', head: 'pass', base: 'missing' }])
    expect(isRedOnBase(rows[0])).toBe(false)
  })

  it('flags a PR whose new test passes on the base, fix or not', () => {
    const proof = {
      mergeBase: 'b'.repeat(40),
      results: [{ path: 'a.test.ts', head: 'pass', base: 'pass' }],
      tests: [{ path: 'a.test.ts', name: 'adds two', head: 'pass', base: 'pass' }],
      e2e: []
    }
    for (const enforced of [true, false]) {
      const verdict = judgeProof({ results: proof.results, exemption: null, enforced })
      const record = buildProofRecord({
        pr: 7,
        headSha: 'h'.repeat(40),
        mergeBase: proof.mergeBase,
        enforced,
        verdict,
        proof
      })
      expect(record).toMatchObject({
        version: 1,
        pr: 7,
        headSha: 'h'.repeat(40),
        enforced,
        flagged: true,
        redOnBase: 0,
        verdict: { ok: !enforced }
      })
    }
  })

  it('counts the tests red on the base and does not flag the PR', () => {
    const proof = {
      mergeBase: 'b',
      results: [{ path: 'a.test.ts', head: 'pass', base: 'fail' }],
      tests: [
        { path: 'a.test.ts', name: 'one', head: 'pass', base: 'fail' },
        { path: 'a.test.ts', name: 'two', head: 'pass', base: 'pass' }
      ],
      e2e: []
    }
    const verdict = judgeProof({ results: proof.results, exemption: null })
    const record = buildProofRecord({
      pr: 7,
      headSha: 'h',
      mergeBase: 'b',
      enforced: true,
      verdict,
      proof
    })
    expect(record).toMatchObject({ redOnBase: 1, flagged: false, verdict: { ok: true } })
  })

  it('lists the tests red on the base and caps a long list', () => {
    const tests = Array.from({ length: 52 }, (_, index) => ({
      path: 'a.test.ts',
      name: `case ${index}`,
      head: 'pass',
      base: index === 0 ? 'unloaded' : 'fail'
    }))
    tests.push({ path: 'a.test.ts', name: 'broken', head: 'fail', base: 'fail' })
    const summary = formatTestSummary(tests)
    expect(summary).toContain('52 of 53 test(s) fail on the base and pass on the PR.')
    expect(summary).toContain('- `a.test.ts` › case 0: head pass, base fail (file did not load)')
    expect(summary).toContain('- `a.test.ts` › case 49: head pass, base fail')
    expect(summary).not.toContain('case 50:')
    expect(summary).toContain('- … 2 more in the fix-pr-proof artifact')
    expect(summary).toContain('Red on the PR:\n- `a.test.ts` › broken: head fail, base fail')
  })
})
