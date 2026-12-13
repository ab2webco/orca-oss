import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  MOBILE_VITEST_INCLUDE,
  VITEST_INCLUDE,
  classifyPath,
  findExemption,
  formatSummary,
  isFixTitle,
  judgeProof,
  planProof,
  planVitestRuns
} from './fix-pr-proof-scope.mjs'

function readInclude(configPath) {
  const config = readFileSync(fileURLToPath(new URL(configPath, import.meta.url)), 'utf8')
  const start = config.indexOf('include: [')
  const block = config.slice(start, config.indexOf(']', start))
  return [...block.matchAll(/'([^']+)'/g)].map((match) => match[1])
}

describe('fix PR proof scope', () => {
  it('judges only conventional fix titles', () => {
    expect(isFixTitle('fix: a launch fails')).toBe(true)
    expect(isFixTitle('fix(game): a launch fails (ORCA-977)')).toBe(true)
    expect(isFixTitle('fix!: drop the old flag')).toBe(true)
    expect(isFixTitle('feat(game): fix-ups')).toBe(false)
    expect(isFixTitle('fixture: new data')).toBe(false)
    expect(isFixTitle('Fix the thing')).toBe(false)
  })

  it('reads an exemption only when it gives a reason', () => {
    expect(findExemption('Summary\n\nFix-proof exemption: needs a real GPU\n')).toBe(
      'needs a real GPU'
    )
    expect(findExemption('  Fix-proof exemption:   timing only  ')).toBe('timing only')
    expect(findExemption('Fix-proof exemption:')).toBeNull()
    expect(findExemption('mentions Fix-proof exemption: mid-line')).toBeNull()
    expect(findExemption(null)).toBeNull()
  })

  // Why: a test file vitest collects but this list misses would be reverted as source code.
  it('mirrors test.include in config/vitest.config.ts', () => {
    expect(readInclude('../vitest.config.ts')).toEqual(VITEST_INCLUDE)
  })

  // Why: the same for mobile/, whose node project is the first include in its config.
  it('mirrors test.include in mobile/vitest.config.ts under mobile/', () => {
    expect(readInclude('../../mobile/vitest.config.ts').map((glob) => `mobile/${glob}`)).toEqual(
      MOBILE_VITEST_INCLUDE
    )
    for (const glob of readInclude('../../mobile/vitest.render.config.ts')) {
      expect(classifyPath(`mobile/${glob.replace('**/*', 'components/a')}`)).toBe('checked')
    }
  })

  it('runs each suite with its own config from its own directory', () => {
    expect(
      planVitestRuns(['src/a.test.ts', 'mobile/src/b.test.ts', 'mobile/src/c.render.test.tsx'])
    ).toEqual([
      { dir: '.', config: 'config/vitest.config.ts', files: ['src/a.test.ts'] },
      {
        dir: 'mobile',
        config: 'vitest.config.ts',
        files: ['src/b.test.ts', 'src/c.render.test.tsx']
      }
    ])
  })

  it('tells checked tests, E2E specs, test support and source apart', () => {
    expect(classifyPath('src/main/a.test.ts')).toBe('checked')
    expect(classifyPath('src/renderer/src/b.test.tsx')).toBe('checked')
    expect(classifyPath('config/scripts/c.test.mjs')).toBe('checked')
    expect(classifyPath('tests/e2e/wire/d.unit.test.ts')).toBe('checked')
    expect(classifyPath('resources/claude-plugins/orca-game/tests/e.spec.ts')).toBe('checked')
    expect(classifyPath('mobile/src/f.test.ts')).toBe('checked')
    expect(classifyPath('mobile/src/components/g.render.test.tsx')).toBe('checked')
    expect(classifyPath('mobile/src/components/g.tsx')).toBe('source')
    expect(classifyPath('tests/e2e/sidebar.spec.ts')).toBe('e2e')
    expect(classifyPath('src/cli/index-test-harness.ts')).toBe('support')
    expect(classifyPath('src/main/agent-hooks/server.test-fixtures.ts')).toBe('support')
    expect(classifyPath('src/main/daemon/daemon-init-dependency-mocks.ts')).toBe('support')
    expect(classifyPath('config/scripts/__fixtures__/repo/a.ts')).toBe('support')
    expect(classifyPath('tests/e2e/helpers/launch.ts')).toBe('support')
    expect(classifyPath('src/main/game/launch.ts')).toBe('source')
    expect(classifyPath('src/main/contest/attestation.ts')).toBe('source')
    expect(classifyPath('docs/reference/ci-merge-queue.md')).toBe('source')
  })

  it('runs surviving tests and reverts only source changes', () => {
    const plan = planProof([
      { status: 'M', path: 'src/a.ts' },
      { status: 'A', path: 'src/a.test.ts' },
      { status: 'D', path: 'src/old.test.ts' },
      { status: 'A', path: 'src/a-test-harness.ts' },
      { status: 'M', path: 'tests/e2e/a.spec.ts' }
    ])
    expect(plan).toEqual({
      checked: ['src/a.test.ts'],
      e2e: ['tests/e2e/a.spec.ts'],
      revert: [{ status: 'M', path: 'src/a.ts' }]
    })
  })

  it('passes a fix with one test red on the base', () => {
    const verdict = judgeProof({
      results: [
        { path: 'a.test.ts', head: 'pass', base: 'fail' },
        { path: 'b.test.ts', head: 'pass', base: 'pass' }
      ],
      exemption: null
    })
    expect(verdict.ok).toBe(true)
  })

  it('fails a fix whose tests all pass on the base unless it is exempt', () => {
    const results = [{ path: 'a.test.ts', head: 'pass', base: 'pass' }]
    expect(judgeProof({ results, exemption: null })).toMatchObject({ ok: false })
    expect(judgeProof({ results, exemption: 'needs hardware' })).toMatchObject({ ok: true })
  })

  it('fails a fix with no test file unless it is exempt', () => {
    expect(judgeProof({ results: [], exemption: null }).ok).toBe(false)
    expect(judgeProof({ results: [], exemption: 'CI-only change' }).ok).toBe(true)
  })

  // Why: an exemption excuses a missing proof, never a test that is red on the PR.
  it('fails a test that is red on the PR even with an exemption', () => {
    const results = [{ path: 'a.test.ts', head: 'fail', base: 'fail' }]
    expect(judgeProof({ results, exemption: 'any' }).ok).toBe(false)
  })

  // Why: a PR that is not a fix gets the proof as a report (ORCA-1596), never a red job.
  it('flags a non-fix PR whose tests all pass on the base without failing it', () => {
    const green = [{ path: 'a.test.ts', head: 'pass', base: 'pass' }]
    expect(judgeProof({ results: green, exemption: null, enforced: false })).toEqual({
      ok: true,
      flagged: true,
      reason:
        'Report only, not a fix PR: Every new or changed test passes on the base too, so none proves the change.'
    })
    const red = [{ path: 'a.test.ts', head: 'pass', base: 'fail' }]
    expect(judgeProof({ results: red, exemption: null, enforced: false })).toMatchObject({
      ok: true,
      flagged: false
    })
    const broken = [{ path: 'a.test.ts', head: 'fail', base: 'fail' }]
    expect(judgeProof({ results: broken, exemption: null, enforced: false }).ok).toBe(true)
    expect(judgeProof({ results: green, exemption: null })).toMatchObject({
      ok: false,
      flagged: true
    })
  })

  it('names each file and what it reads as in the summary', () => {
    const summary = formatSummary({
      mergeBase: '0123456789abcdef',
      results: [
        { path: 'a.test.ts', head: 'pass', base: 'fail' },
        { path: 'b.test.ts', head: 'pass', base: 'pass' }
      ],
      tests: [
        { path: 'a.test.ts', name: 'adds two', head: 'pass', base: 'fail' },
        { path: 'b.test.ts', name: 'keeps one', head: 'pass', base: 'pass' }
      ],
      e2e: ['tests/e2e/a.spec.ts'],
      verdict: { ok: true, reason: 'ok' }
    })
    expect(summary).toContain(
      '| `a.test.ts` | pass | fail | regression test (red on base, green on head) |'
    )
    expect(summary).toContain('| `b.test.ts` | pass | pass | guard only (green on both) |')
    expect(summary).toContain('1 of 2 test(s) fail on the base and pass on the PR.')
    expect(summary).toContain('- `a.test.ts` › adds two: head pass, base fail')
    expect(summary).toContain('- `tests/e2e/a.spec.ts`')
  })
})
