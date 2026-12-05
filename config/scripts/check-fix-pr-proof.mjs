#!/usr/bin/env node
// "A new test proves a fix only if it fails without it" (trap 4) was prose the lead asked for
// by hand (ORCA-1511). For a `fix` PR this runs the vitest files it adds or changes on the PR,
// then again with the PR's non-test changes reverted to the merge base. Every PR also gets a
// scan of its changed tests for weakened assertions.
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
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
  planProof
} from './fix-pr-proof-scope.mjs'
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
 * @param {{ cwd: string, base: string, runTests: (files: string[]) => Map<string, string> }} input
 */
export function proveFixPr({ cwd, base, runTests }) {
  // Why refuse: the base run rewrites tracked files and a hard reset puts HEAD back.
  if (git(cwd, ['status', '--porcelain', '--untracked-files=no']).trim() !== '') {
    throw new Error('the working tree has uncommitted changes; commit them before the proof')
  }
  const mergeBase = git(cwd, ['merge-base', base, 'HEAD']).trim()
  const plan = planProof(changedPaths(cwd, mergeBase))
  if (plan.checked.length === 0) {
    return { mergeBase, ...plan, results: [] }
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
    head: onHead.get(path) ?? 'missing',
    base: onBase.get(path) ?? 'missing'
  }))
  return { mergeBase, ...plan, results }
}

/** Runs the files with the repo config and reads each file's status from the JSON report. */
export function runVitest(cwd, files) {
  const dir = mkdtempSync(join(tmpdir(), 'fix-pr-proof-'))
  const outputFile = join(dir, 'report.json')
  try {
    const run = spawnSync(
      process.execPath,
      [
        join(cwd, 'node_modules', 'vitest', 'vitest.mjs'),
        'run',
        '--config',
        'config/vitest.config.ts',
        '--reporter=json',
        `--outputFile=${outputFile}`,
        ...files
      ],
      { cwd, stdio: ['ignore', 'inherit', 'inherit'] }
    )
    if (!existsSync(outputFile)) {
      throw new Error(`vitest wrote no report (exit ${run.status ?? run.signal})`)
    }
    const report = JSON.parse(readFileSync(outputFile, 'utf8'))
    const statuses = new Map()
    for (const file of report.testResults ?? []) {
      const path = relative(cwd, file.name).split(sep).join('/')
      statuses.set(path, file.status === 'failed' ? 'fail' : 'pass')
    }
    return statuses
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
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

/** The PR under judgment: the event (its body read live), or flags when run by hand. */
export async function readPr({
  argv = process.argv.slice(2),
  env = process.env,
  cwd = process.cwd(),
  fetchPr = fetchPrFromApi
} = {}) {
  // pnpm passes the `--` of `pnpm run check:fix-pr-proof -- --title …` through.
  const { values } = parseArgs({
    args: argv[0] === '--' ? argv.slice(1) : argv,
    options: { base: { type: 'string' }, title: { type: 'string' }, body: { type: 'string' } }
  })
  const eventName = env.GITHUB_EVENT_NAME ?? ''
  if (eventName === 'pull_request') {
    const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
    return {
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
    title: values.title ?? '',
    body: values.body ?? '',
    base: values.base ?? 'origin/main',
    queued: false
  }
}

async function main() {
  const pr = await readPr()
  const cwd = process.cwd()
  const exemption = findExemption(pr.body)
  const weakened = scanWeakenedAssertions(cwd, pr.base)
  report(formatWeakened(weakened, exemption))
  let ok = weakened.findings.length === 0 || exemption !== null
  if (pr.queued) {
    report(
      "## Fix PR proof\n\nNot run in the merge queue: a batch can hold several PRs, so each PR's own pull_request run is the proof."
    )
  } else if (!isFixTitle(pr.title)) {
    report(`## Fix PR proof\n\nNot a fix PR (title \`${pr.title}\`), so there is nothing to prove.`)
  } else {
    const proof = proveFixPr({ cwd, base: pr.base, runTests: (files) => runVitest(cwd, files) })
    const verdict = judgeProof({ results: proof.results, exemption })
    report(formatSummary({ ...proof, verdict }))
    ok = ok && verdict.ok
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
