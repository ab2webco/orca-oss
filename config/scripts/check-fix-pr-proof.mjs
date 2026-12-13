#!/usr/bin/env node
// "A new test proves a fix only if it fails without it" (trap 4) was prose the lead asked for
// by hand (ORCA-1511). This runs the vitest files a PR adds or changes on the PR, then again with
// its non-test changes reverted to the merge base, and records each test's result for the lead
// (ORCA-1596); only a `fix` PR fails on it. Every PR also gets a scan of its changed tests for
// weakened assertions.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { fetchPrFromApi, prTextForEvent } from './check-pr-text-attribution.mjs'
import {
  classifyPath,
  findExemption,
  formatSummary,
  isFixTitle,
  judgeProof,
  planProof,
  planVitestRuns
} from './fix-pr-proof-scope.mjs'
import { buildProofRecord, compareTests } from './fix-pr-proof-record.mjs'
import { findWeakenedAssertions, formatWeakened, parseUnifiedDiff } from './weakened-assertions.mjs'

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, GIT_LITERAL_PATHSPECS: '1' }
  })
}

export function changedPaths(cwd, base) {
  const fields = git(cwd, ['diff', '--name-status', '--no-renames', '-z', base, 'HEAD'])
    .split('\0')
    .filter(Boolean)
  const changes = []
  for (let index = 0; index + 1 < fields.length; index += 2) {
    changes.push({ status: fields[index][0], path: fields[index + 1] })
  }
  return changes
}

function revertNonTest(cwd, mergeBase, changes) {
  const restore = []
  for (const change of changes) {
    if (change.status === 'A') {
      rmSync(join(cwd, change.path), { force: true })
    } else {
      restore.push(change.path)
    }
  }
  for (let start = 0; start < restore.length; start += 200) {
    git(cwd, ['checkout', mergeBase, '--', ...restore.slice(start, start + 200)])
  }
}

/**
 * @param {{ cwd: string, base: string, runTests: (files: string[]) => Map<string, import('./fix-pr-proof-record.mjs').FileRun> }} input
 */
export function proveFixPr({ cwd, base, runTests }) {
  // Why refuse: the base run rewrites tracked files and a hard reset puts HEAD back.
  if (git(cwd, ['status', '--porcelain', '--untracked-files=no']).trim() !== '') {
    throw new Error('the working tree has uncommitted changes; commit them before the proof')
  }
  const mergeBase = git(cwd, ['merge-base', base, 'HEAD']).trim()
  const plan = planProof(changedPaths(cwd, mergeBase))
  if (plan.checked.length === 0) {
    return { mergeBase, ...plan, results: [], tests: [] }
  }
  const onHead = runTests(plan.checked)
  let onBase
  try {
    revertNonTest(cwd, mergeBase, plan.revert)
    onBase = runTests(plan.checked)
  } finally {
    git(cwd, ['reset', '--quiet', '--hard', 'HEAD'])
  }
  const results = plan.checked.map((path) => ({
    path,
    head: onHead.get(path)?.status ?? 'missing',
    base: onBase.get(path)?.status ?? 'missing'
  }))
  const tests = plan.checked.flatMap((path) =>
    compareTests({ path, head: onHead.get(path), base: onBase.get(path) })
  )
  return { mergeBase, ...plan, results, tests }
}

const TEST_STATUS = { passed: 'pass', failed: 'fail' }

/** Runs one suite's files with its config and reads each file's and test's status from the JSON report. */
function runVitestSuite(cwd, run, statuses) {
  const suiteCwd = join(cwd, run.dir)
  const vitest = join(suiteCwd, 'node_modules', 'vitest', 'vitest.mjs')
  if (!existsSync(vitest)) {
    throw new Error(`${relative(cwd, vitest)} is missing; install ${run.dir} first`)
  }
  const dir = mkdtempSync(join(tmpdir(), 'fix-pr-proof-'))
  const outputFile = join(dir, 'report.json')
  try {
    const result = spawnSync(
      process.execPath,
      [
        vitest,
        'run',
        '--config',
        run.config,
        '--reporter=json',
        `--outputFile=${outputFile}`,
        ...run.files
      ],
      { cwd: suiteCwd, stdio: ['ignore', 'inherit', 'inherit'] }
    )
    if (!existsSync(outputFile)) {
      throw new Error(
        `vitest wrote no report in ${run.dir} (exit ${result.status ?? result.signal})`
      )
    }
    const report = JSON.parse(readFileSync(outputFile, 'utf8'))
    for (const file of report.testResults ?? []) {
      const path = relative(cwd, file.name).split(sep).join('/')
      statuses.set(path, {
        status: file.status === 'failed' ? 'fail' : 'pass',
        tests: (file.assertionResults ?? []).map((test) => ({
          name: test.fullName,
          status: TEST_STATUS[test.status] ?? 'skip'
        }))
      })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Runs the files, each with the config of the suite that owns it, keyed by repo-relative path. */
export function runVitest(cwd, files) {
  const statuses = new Map()
  for (const run of planVitestRuns(files)) {
    runVitestSuite(cwd, run, statuses)
  }
  return statuses
}

function report(text) {
  process.stdout.write(`${text}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
  }
}

/**
 * The checkout is GitHub's merge ref, rebuilt when the base branch moves, so its first parent
 * can be newer than the event's base.sha; diffing from base.sha would read main's own new
 * commits as the PR's.
 */
export function pullRequestBase(cwd, pullRequest) {
  try {
    if (git(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD^2']).trim() === pullRequest.head.sha) {
      return git(cwd, ['rev-parse', 'HEAD^1']).trim()
    }
  } catch {
    // HEAD has one parent: a checkout of the head commit itself.
  }
  return pullRequest.base.sha
}

/** Weakened assertions in the vitest files the PR changes, measured from the merge base. */
export function scanWeakenedAssertions(cwd, base) {
  const mergeBase = git(cwd, ['merge-base', base, 'HEAD']).trim()
  const tests = changedPaths(cwd, mergeBase)
    .map((change) => change.path)
    .filter((path) => classifyPath(path) === 'checked')
  if (tests.length === 0) {
    return { findings: [], deleted: [] }
  }
  const diff = git(cwd, [
    '-c',
    'core.quotePath=false',
    'diff',
    '-U0',
    '--no-renames',
    '--no-color',
    mergeBase,
    'HEAD',
    '--',
    ...tests
  ])
  return findWeakenedAssertions(parseUnifiedDiff(diff))
}

/**
 * A re-run reuses the push's pull_request payload, so its body is read live: an exemption added
 * after the push counts on the re-run (ORCA-1571). The title stays the payload's, since pr.yml
 * gated the install on it.
 */
export async function livePullRequestBody(pullRequest, fetchPr) {
  try {
    return (await fetchPr(pullRequest.number)).body
  } catch (error) {
    console.warn(
      `Could not read PR #${pullRequest.number} live (${error.message}); using its body from the push.`
    )
    return pullRequest.body
  }
}

function parseCliArgs(argv) {
  // pnpm passes the `--` of `pnpm run check:fix-pr-proof -- --title …` through.
  return parseArgs({
    args: argv[0] === '--' ? argv.slice(1) : argv,
    options: {
      base: { type: 'string' },
      title: { type: 'string' },
      body: { type: 'string' },
      record: { type: 'string' },
      plan: { type: 'boolean' }
    }
  }).values
}

/** The PR under judgment: the event (its body read live), or flags when run by hand. */
export async function readPr({
  argv = process.argv.slice(2),
  env = process.env,
  cwd = process.cwd(),
  fetchPr = fetchPrFromApi
} = {}) {
  const values = parseCliArgs(argv)
  const eventName = env.GITHUB_EVENT_NAME ?? ''
  if (eventName === 'pull_request') {
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
    return {
      number: event.pull_request.number,
      headSha: event.pull_request.head.sha,
      title: event.pull_request.title,
      body: await livePullRequestBody(event.pull_request, fetchPr),
      base: pullRequestBase(cwd, event.pull_request),
      queued: false
    }
  }
  if (eventName === 'merge_group') {
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
    const pr = await prTextForEvent({ eventName, event, fetchPr })
    return { title: pr.title, body: pr.body, base: event.merge_group.base_sha, queued: true }
  }
  return {
    number: null,
    headSha: git(cwd, ['rev-parse', 'HEAD']).trim(),
    title: values.title ?? '',
    body: values.body ?? '',
    base: values.base ?? 'origin/main',
    queued: false
  }
}

/**
 * Whether the proof will run vitest, so the job installs dependencies only then: a
 * pull_request that adds or changes a vitest file. `mobile` says whether one is a mobile/ test,
 * which needs mobile's own install too. Reads no API, unlike readPr.
 */
export function planTestRun({ env = process.env, cwd = process.cwd() } = {}) {
  if ((env.GITHUB_EVENT_NAME ?? '') !== 'pull_request') {
    return { run: false, mobile: false }
  }
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
  const mergeBase = git(cwd, [
    'merge-base',
    pullRequestBase(cwd, event.pull_request),
    'HEAD'
  ]).trim()
  const runs = planVitestRuns(planProof(changedPaths(cwd, mergeBase)).checked)
  return { run: runs.length > 0, mobile: runs.some((run) => run.dir === 'mobile') }
}

function writeRecord(path, record) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`)
}

/** Runs the proof, reports it and writes its record; returns whether it passed. */
function runProof({ cwd, pr, exemption, enforced, recordPath }) {
  const proof = proveFixPr({ cwd, base: pr.base, runTests: (files) => runVitest(cwd, files) })
  if (!enforced && proof.checked.length === 0) {
    report(
      `## Fix PR proof\n\nNot a fix PR (title \`${pr.title}\`) and no vitest file changed, so there is nothing to prove.`
    )
    return true
  }
  const verdict = judgeProof({ results: proof.results, exemption, enforced })
  report(formatSummary({ ...proof, verdict }))
  if (recordPath) {
    const { mergeBase } = proof
    const record = { pr: pr.number, headSha: pr.headSha, mergeBase, enforced, verdict, proof }
    writeRecord(recordPath, buildProofRecord(record))
  }
  return verdict.ok
}

async function main() {
  const values = parseCliArgs(process.argv.slice(2))
  const cwd = process.cwd()
  if (values.plan) {
    const { run, mobile } = planTestRun({ cwd })
    console.log(run ? 'The PR changes vitest files: run them.' : 'No vitest file to run.')
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `run=${run}\nmobile=${mobile}\n`)
    }
    return
  }
  const pr = await readPr()
  const exemption = findExemption(pr.body)
  const weakened = scanWeakenedAssertions(cwd, pr.base)
  report(formatWeakened(weakened, exemption))
  let ok = weakened.findings.length === 0 || exemption !== null
  const enforced = isFixTitle(pr.title)
  const recordPath = values.record ?? process.env.FIX_PR_PROOF_RECORD
  if (pr.queued) {
    report(
      "## Fix PR proof\n\nNot run in the merge queue: a batch can hold several PRs, so each PR's own pull_request run is the proof."
    )
  } else if (enforced) {
    ok = runProof({ cwd, pr, exemption, enforced, recordPath }) && ok
  } else {
    // Why caught: the proof only reports on a PR that is not a fix, so it never fails the job.
    try {
      runProof({ cwd, pr, exemption, enforced, recordPath })
    } catch (error) {
      report(`## Fix PR proof\n\nReport only, not a fix PR: the base run failed: ${error.message}`)
    }
  }
  if (!ok) {
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Fix PR proof failed: ${error.message}`)
    process.exitCode = 1
  })
}
