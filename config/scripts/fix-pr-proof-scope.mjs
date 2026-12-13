// Pure rules of the fix PR proof (trap 4): which PRs it judges, which changed files it runs,
// which it reverts to the merge base, and the verdict. Git and vitest live in check-fix-pr-proof.mjs.
import { formatTestSummary } from './fix-pr-proof-record.mjs'

// Mirrors `test.include` in config/vitest.config.ts; a test pins the two together.
export const VITEST_INCLUDE = [
  'src/**/*.test.ts',
  'src/**/*.test.tsx',
  'config/scripts/**/*.test.ts',
  'config/scripts/**/*.test.mjs',
  'tests/tools/**/*.test.mjs',
  'tests/e2e/**/*.unit.test.ts',
  'resources/claude-plugins/*/tests/**/*.spec.ts'
]

// Mirrors the node project's `test.include` in mobile/vitest.config.ts with the `mobile/` prefix;
// its render project's `*.render.test.tsx` falls under the second glob.
export const MOBILE_VITEST_INCLUDE = ['mobile/src/**/*.test.ts', 'mobile/src/**/*.test.tsx']

// Why a suite per directory: mobile/ is its own pnpm project, so its tests need its install
// and its config, run from there.
export const VITEST_SUITES = [
  { dir: '.', config: 'config/vitest.config.ts', include: VITEST_INCLUDE },
  { dir: 'mobile', config: 'vitest.config.ts', include: MOBILE_VITEST_INCLUDE }
]

export const EXEMPTION_LABEL = 'Fix-proof exemption:'

function globToRegExp(glob) {
  const source = glob
    .split('**/')
    .map((part) => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'))
    .join('(?:.*/)?')
  return new RegExp(`^${source}$`)
}

const SUITE_PATTERNS = VITEST_SUITES.map((suite) => suite.include.map(globToRegExp))
const E2E_SPEC = /^tests\/e2e\/.*\.spec\.ts$/
// Why broad: a helper misread as product code is reverted, its test breaks on the base and
// reads as a regression test; a product file misread as a helper only costs an exemption.
const SUPPORT_DIR = /(?:^|\/)(?:__fixtures__|__mocks__|__tests__|__snapshots__|fixtures|tests)\//
const SUPPORT_NAME = /(?:^|[.-])(?:test|tests|testing|spec|fixtures?|mocks?|harness)(?:[.-]|$)/

export function isFixTitle(title) {
  return /^fix(?:\([^)]*\))?!?:/.test(title ?? '')
}

export function findExemption(body) {
  for (const line of (body ?? '').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed.startsWith(EXEMPTION_LABEL)) {
      const reason = trimmed.slice(EXEMPTION_LABEL.length).trim()
      if (reason !== '') {
        return reason
      }
    }
  }
  return null
}

function suiteIndexOf(path) {
  return SUITE_PATTERNS.findIndex((patterns) => patterns.some((pattern) => pattern.test(path)))
}

/**
 * The vitest runs for the checked files: each suite's files, relative to its directory.
 * @param {string[]} files repo-relative test paths
 */
export function planVitestRuns(files) {
  const runs = VITEST_SUITES.map((suite) => ({ dir: suite.dir, config: suite.config, files: [] }))
  for (const file of files) {
    const run = runs[suiteIndexOf(file)]
    if (run) {
      run.files.push(run.dir === '.' ? file : file.slice(run.dir.length + 1))
    }
  }
  return runs.filter((run) => run.files.length > 0)
}

/** @returns {'checked' | 'e2e' | 'support' | 'source'} */
export function classifyPath(path) {
  if (suiteIndexOf(path) !== -1) {
    return 'checked'
  }
  if (E2E_SPEC.test(path)) {
    return 'e2e'
  }
  const name = path.slice(path.lastIndexOf('/') + 1)
  return SUPPORT_DIR.test(path) || SUPPORT_NAME.test(name) ? 'support' : 'source'
}

/**
 * @param {{ status: string, path: string }[]} changes `git diff --name-status --no-renames`
 */
export function planProof(changes) {
  const checked = []
  const e2e = []
  const revert = []
  for (const change of changes) {
    const kind = classifyPath(change.path)
    if (kind === 'checked' && change.status !== 'D') {
      checked.push(change.path)
    } else if (kind === 'e2e' && change.status !== 'D') {
      e2e.push(change.path)
    } else if (kind === 'source') {
      revert.push(change)
    }
  }
  return { checked, e2e, revert }
}

/**
 * @param {{ results: { path: string, head: string, base: string }[], exemption: string | null }} input
 */
export function judgeProof({ results, exemption, enforced = true }) {
  const kind = enforced ? 'fix' : 'change'
  const redOnHead = results.filter((result) => result.head !== 'pass')
  let gap = null
  if (results.length === 0) {
    gap = `The ${enforced ? 'fix ' : ''}PR adds or changes no vitest test file.`
  } else if (results.every((result) => result.base === 'pass')) {
    gap = `Every new or changed test passes on the base too, so none proves the ${kind}.`
  }
  // Why separate from ok: a PR that is not a fix is judged the same way but never fails.
  const flagged = gap !== null
  let verdict
  if (redOnHead.length > 0) {
    verdict = {
      ok: false,
      reason: `${redOnHead.length} checked test file(s) fail on the PR itself.`
    }
  } else if (gap === null) {
    verdict = {
      ok: true,
      reason: 'At least one new or changed test fails on the base and passes on the PR.'
    }
  } else if (exemption !== null) {
    verdict = { ok: true, reason: `${gap} Exempt: ${exemption}` }
  } else if (enforced) {
    verdict = {
      ok: false,
      reason: `${gap} Add a test that fails without the fix, or a \`${EXEMPTION_LABEL} <reason>\` line to the PR body.`
    }
  } else {
    verdict = { ok: true, reason: gap }
  }
  if (!enforced) {
    return { ok: true, flagged, reason: `Report only, not a fix PR: ${verdict.reason}` }
  }
  return { ...verdict, flagged }
}

function readsAs({ head, base }) {
  if (head !== 'pass') {
    return 'fails on the PR itself'
  }
  return base === 'pass'
    ? 'guard only (green on both)'
    : 'regression test (red on base, green on head)'
}

export function formatSummary({ mergeBase, results, tests = [], e2e, verdict }) {
  const lines = [
    '## Fix PR proof',
    '',
    `${verdict.ok ? 'Passed' : 'Failed'}: ${verdict.reason}`,
    ''
  ]
  if (results.length > 0) {
    lines.push(
      `Base: merge base \`${mergeBase.slice(0, 10)}\` with the PR's non-test changes reverted.`,
      ''
    )
    lines.push('| Test file | Head | Base | Reads as |', '| --- | --- | --- | --- |')
    for (const result of results) {
      lines.push(`| \`${result.path}\` | ${result.head} | ${result.base} | ${readsAs(result)} |`)
    }
    lines.push('')
    if (tests.length > 0) {
      lines.push(formatTestSummary(tests))
    }
  }
  if (e2e.length > 0) {
    lines.push(
      'Not checked (E2E specs are out of scope):',
      ...e2e.map((path) => `- \`${path}\``),
      ''
    )
  }
  return lines.join('\n')
}
