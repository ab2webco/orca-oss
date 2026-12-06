// Per-test results of the fix PR proof and the JSON record the job uploads, so the lead reads
// which tests are red on the base from CI, bound to the PR head, not from a member's worktree
// (ORCA-1596). Pure: git and vitest live in check-fix-pr-proof.mjs.

export const PROOF_RECORD_VERSION = 1
export const PROOF_ARTIFACT_NAME = 'fix-pr-proof'
export const PROOF_RECORD_FILE = 'fix-pr-proof.json'
const LISTED_TESTS = 50

/**
 * @typedef {{ status: 'pass' | 'fail', tests: { name: string, status: 'pass' | 'fail' | 'skip' }[] }} FileRun
 * @typedef {'pass' | 'fail' | 'skip' | 'missing' | 'unloaded'} BaseStatus
 */

/**
 * One row per test the head run reports. `unloaded`: the file failed on the base before any
 * test ran, usually an import of a module the PR adds.
 * @param {{ path: string, head: FileRun | undefined, base: FileRun | undefined }} input
 */
export function compareTests({ path, head, base }) {
  const baseTests = new Map((base?.tests ?? []).map((test) => [test.name, test.status]))
  const unloaded = base?.status === 'fail' && baseTests.size === 0
  return (head?.tests ?? []).map((test) => {
    /** @type {BaseStatus} */
    let baseStatus = 'missing'
    if (unloaded) {
      baseStatus = 'unloaded'
    } else if (baseTests.has(test.name)) {
      baseStatus = baseTests.get(test.name)
    }
    return { path, name: test.name, head: test.status, base: baseStatus }
  })
}

export function isRedOnBase(test) {
  return test.head === 'pass' && (test.base === 'fail' || test.base === 'unloaded')
}

/** The JSON the job uploads; `headSha` is the PR head, never the merge ref the job checked out. */
export function buildProofRecord({ pr, headSha, mergeBase, enforced, verdict, proof }) {
  const tests = proof.tests ?? []
  return {
    version: PROOF_RECORD_VERSION,
    pr,
    headSha,
    mergeBase,
    enforced,
    verdict: { ok: verdict.ok, reason: verdict.reason },
    redOnBase: tests.filter(isRedOnBase).length,
    flagged: verdict.flagged === true,
    files: proof.results,
    tests,
    e2e: proof.e2e
  }
}

function testLine(test) {
  const base = test.base === 'unloaded' ? 'fail (file did not load)' : test.base
  return `- \`${test.path}\` › ${test.name}: head ${test.head}, base ${base}`
}

/** Markdown for the job summary: tests red on the base first, then any red on the PR. */
export function formatTestSummary(tests) {
  if (tests.length === 0) {
    return ''
  }
  const red = tests.filter(isRedOnBase)
  const failing = tests.filter((test) => test.head === 'fail')
  const lines = [
    `### Per test`,
    '',
    `${red.length} of ${tests.length} test(s) fail on the base and pass on the PR.`,
    ''
  ]
  for (const [heading, group] of [
    ['Red on the base, green on the PR:', red],
    ['Red on the PR:', failing]
  ]) {
    if (group.length === 0) {
      continue
    }
    lines.push(heading, ...group.slice(0, LISTED_TESTS).map(testLine))
    if (group.length > LISTED_TESTS) {
      lines.push(`- … ${group.length - LISTED_TESTS} more in the ${PROOF_ARTIFACT_NAME} artifact`)
    }
    lines.push('')
  }
  return lines.join('\n')
}
