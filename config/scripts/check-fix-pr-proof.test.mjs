import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  planTestRun,
  proveFixPr,
  pullRequestBase,
  readPr,
  runVitest
} from './check-fix-pr-proof.mjs'
import { judgeProof } from './fix-pr-proof-scope.mjs'

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid'
}
const BUGGY_ADD = 'export const add = (a, b) => a - b\n'
const FIXED_ADD = 'export const add = (a, b) => a + b\n'
const ADD_TEST =
  "import assert from 'node:assert'\nimport { add } from './math.mjs'\nassert.strictEqual(add(2, 3), 5)\n"

const repos = []
afterEach(() => {
  for (const repo of repos.splice(0)) {
    rmSync(repo, { recursive: true, force: true })
  }
})

function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV })
}

function write(cwd, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true })
    writeFileSync(join(cwd, path), text)
  }
}

/** A repo whose `main` holds `base` and whose checked-out branch commits `pr` on top. */
function fixtureRepo(base, pr) {
  const cwd = mkdtempSync(join(tmpdir(), 'fix-pr-proof-fixture-'))
  repos.push(cwd)
  git(cwd, 'init', '-q')
  git(cwd, 'symbolic-ref', 'HEAD', 'refs/heads/main')
  write(cwd, base)
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-q', '-m', 'base')
  git(cwd, 'checkout', '-q', '-b', 'fix')
  write(cwd, pr)
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '-q', '-m', 'fix: the PR')
  return cwd
}

// Why node and not vitest: the fixture repo has no node_modules; this keeps the git
// revert path real while each fixture test is a plain script that throws when red. Each
// script reads as one test named after its file.
const runWithNode = (cwd) => (files) =>
  new Map(
    files.map((file) => {
      const status = spawnSync(process.execPath, [file], { cwd }).status === 0 ? 'pass' : 'fail'
      return [file, { status, tests: [{ name: file, status }] }]
    })
  )

function prove(cwd, exemption = null) {
  const proof = proveFixPr({ cwd, base: 'main', runTests: runWithNode(cwd) })
  return { proof, verdict: judgeProof({ results: proof.results, exemption }) }
}

describe('fix PR proof against a fixture repo', () => {
  it('passes a fix PR whose new test is red on the base', () => {
    const cwd = fixtureRepo(
      { 'config/scripts/math.mjs': BUGGY_ADD },
      { 'config/scripts/math.mjs': FIXED_ADD, 'config/scripts/math.test.mjs': ADD_TEST }
    )
    const { proof, verdict } = prove(cwd)
    expect(proof.results).toEqual([
      { path: 'config/scripts/math.test.mjs', head: 'pass', base: 'fail' }
    ])
    expect(proof.tests).toEqual([
      {
        path: 'config/scripts/math.test.mjs',
        name: 'config/scripts/math.test.mjs',
        head: 'pass',
        base: 'fail'
      }
    ])
    expect(verdict.ok).toBe(true)
  })

  // Why: mobile/ tests run under mobile's own vitest config; read as support, a phone-only fix
  // had no test to prove it (ORCA-1727).
  it('proves a phone-only fix with its mobile/ test', () => {
    const cwd = fixtureRepo(
      { 'mobile/src/math.ts': BUGGY_ADD },
      {
        'mobile/src/math.ts': FIXED_ADD,
        'mobile/src/math.test.ts': ADD_TEST.replace('./math.mjs', './math.ts')
      }
    )
    const { proof, verdict } = prove(cwd)
    expect(proof.results).toEqual([{ path: 'mobile/src/math.test.ts', head: 'pass', base: 'fail' }])
    expect(proof.revert).toEqual([{ status: 'M', path: 'mobile/src/math.ts' }])
    expect(verdict.ok).toBe(true)
  })

  it('fails a fix PR whose new test is green on the base', () => {
    const cwd = fixtureRepo(
      { 'config/scripts/math.mjs': FIXED_ADD },
      {
        'config/scripts/math.mjs': `// tidy\n${FIXED_ADD}`,
        'config/scripts/math.test.mjs': ADD_TEST
      }
    )
    const { proof, verdict } = prove(cwd)
    expect(proof.results).toEqual([
      { path: 'config/scripts/math.test.mjs', head: 'pass', base: 'pass' }
    ])
    expect(verdict.ok).toBe(false)
    expect(prove(cwd, 'not reproducible in a unit test').verdict.ok).toBe(true)
  })

  it('removes a source file the PR adds before the base run', () => {
    const cwd = fixtureRepo(
      { 'config/scripts/readme.md': 'base\n' },
      { 'config/scripts/math.mjs': FIXED_ADD, 'config/scripts/math.test.mjs': ADD_TEST }
    )
    expect(prove(cwd).proof.results[0]).toMatchObject({ head: 'pass', base: 'fail' })
  })

  // Why: a helper the PR adds for its test is reverted only if misread as source, which
  // would turn a guard into a false regression test.
  it('keeps the test support the PR adds on the base run', () => {
    const cwd = fixtureRepo(
      { 'config/scripts/math.mjs': FIXED_ADD },
      {
        'config/scripts/math-test-harness.mjs': "export { add } from './math.mjs'\n",
        'config/scripts/math.test.mjs': ADD_TEST.replace('./math.mjs', './math-test-harness.mjs')
      }
    )
    expect(prove(cwd).proof.results[0]).toMatchObject({ head: 'pass', base: 'pass' })
  })

  it('puts the PR tree back after the base run', () => {
    const cwd = fixtureRepo(
      { 'config/scripts/math.mjs': BUGGY_ADD, 'config/scripts/gone.mjs': 'old\n' },
      {
        'config/scripts/math.mjs': FIXED_ADD,
        'config/scripts/math.test.mjs': ADD_TEST,
        'config/scripts/new.mjs': 'new\n'
      }
    )
    git(cwd, 'rm', '-q', 'config/scripts/gone.mjs')
    git(cwd, 'commit', '-q', '-m', 'fix: drop gone')
    prove(cwd)
    expect(git(cwd, 'status', '--porcelain')).toBe('')
    expect(readFileSync(join(cwd, 'config/scripts/math.mjs'), 'utf8')).toBe(FIXED_ADD)
    expect(readFileSync(join(cwd, 'config/scripts/new.mjs'), 'utf8')).toBe('new\n')
  })

  it('refuses a working tree with uncommitted changes', () => {
    const cwd = fixtureRepo(
      { 'config/scripts/math.mjs': BUGGY_ADD },
      { 'config/scripts/math.mjs': FIXED_ADD, 'config/scripts/math.test.mjs': ADD_TEST }
    )
    write(cwd, { 'config/scripts/math.mjs': 'edited\n' })
    expect(() => prove(cwd)).toThrow(/uncommitted changes/)
  })

  // Why: main moved after the event, and the merge ref was rebuilt on the newer main.
  it('diffs a merge-ref checkout from the base it was built on, not the event base', () => {
    const cwd = fixtureRepo(
      { 'config/scripts/math.mjs': BUGGY_ADD },
      { 'config/scripts/math.mjs': FIXED_ADD, 'config/scripts/math.test.mjs': ADD_TEST }
    )
    const head = git(cwd, 'rev-parse', 'HEAD').trim()
    const eventBase = git(cwd, 'rev-parse', 'main').trim()
    git(cwd, 'checkout', '-q', 'main')
    write(cwd, { 'config/scripts/other.mjs': 'export const other = 1\n' })
    git(cwd, 'add', '-A')
    git(cwd, 'commit', '-q', '-m', 'main moves on')
    const newerBase = git(cwd, 'rev-parse', 'HEAD').trim()
    git(cwd, 'merge', '-q', '--no-ff', '--no-edit', head)
    const pullRequest = { head: { sha: head }, base: { sha: eventBase } }
    expect(pullRequestBase(cwd, pullRequest)).toBe(newerBase)
    git(cwd, 'checkout', '-q', head)
    expect(pullRequestBase(cwd, pullRequest)).toBe(eventBase)
  })
})

// Why: a re-run reuses the push's payload, so an exemption added after the push lives only in
// the live PR (ORCA-1571).
describe('readPr on a pull_request event', () => {
  function pullRequestEnv(body) {
    const dir = mkdtempSync(join(tmpdir(), 'fix-proof-event-'))
    repos.push(dir)
    const eventPath = join(dir, 'event.json')
    const pullRequest = {
      number: 7,
      title: 'fix: x',
      body,
      base: { sha: 'b' },
      head: { sha: 'h' }
    }
    writeFileSync(eventPath, JSON.stringify({ pull_request: pullRequest }))
    return {
      cwd: dir,
      env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: eventPath }
    }
  }

  it('judges the live body, so a re-run sees an exemption added after the push', async () => {
    const { cwd, env } = pullRequestEnv('no exemption at push time')
    const fetched = []
    const pr = await readPr({
      argv: [],
      env,
      cwd,
      fetchPr: async (number) => {
        fetched.push(number)
        return { title: 'fix: x', body: 'Fix-proof exemption: added later' }
      }
    })
    expect(fetched).toEqual([7])
    expect(pr).toEqual({
      number: 7,
      headSha: 'h',
      title: 'fix: x',
      body: 'Fix-proof exemption: added later',
      base: 'b',
      queued: false
    })
  })

  it('falls back to the body from the push when the PR cannot be read', async () => {
    const { cwd, env } = pullRequestEnv('body at push time')
    const pr = await readPr({
      argv: [],
      env,
      cwd,
      fetchPr: async () => {
        throw new Error('GET pulls/7 returned 502')
      }
    })
    expect(pr.body).toBe('body at push time')
  })
})

describe('planTestRun', () => {
  function eventEnv(eventName, payload) {
    const dir = mkdtempSync(join(tmpdir(), 'fix-proof-plan-'))
    repos.push(dir)
    const eventPath = join(dir, 'event.json')
    writeFileSync(eventPath, JSON.stringify(payload))
    return { GITHUB_EVENT_NAME: eventName, GITHUB_EVENT_PATH: eventPath }
  }

  function pullRequestFor(cwd) {
    return {
      pull_request: {
        head: { sha: git(cwd, 'rev-parse', 'HEAD').trim() },
        base: { sha: git(cwd, 'rev-parse', 'main').trim() }
      }
    }
  }

  // Why: the job installs dependencies only when this says the proof will run vitest.
  it('runs the base proof for any PR that adds or changes a vitest file', () => {
    const cwd = fixtureRepo(
      { 'config/scripts/math.mjs': BUGGY_ADD },
      { 'config/scripts/math.mjs': FIXED_ADD, 'config/scripts/math.test.mjs': ADD_TEST }
    )
    expect(planTestRun({ cwd, env: eventEnv('pull_request', pullRequestFor(cwd)) })).toEqual({
      run: true,
      mobile: false
    })
  })

  // Why: the job installs mobile/ only when a mobile/ test will run.
  it('asks for the mobile install when the PR changes a mobile/ test', () => {
    const cwd = fixtureRepo(
      { 'mobile/src/math.ts': BUGGY_ADD },
      { 'mobile/src/math.ts': FIXED_ADD, 'mobile/src/math.test.ts': ADD_TEST }
    )
    expect(planTestRun({ cwd, env: eventEnv('pull_request', pullRequestFor(cwd)) })).toEqual({
      run: true,
      mobile: true
    })
  })

  it('skips a PR with no vitest file and the merge queue', () => {
    const cwd = fixtureRepo(
      { 'config/scripts/math.mjs': BUGGY_ADD },
      { 'config/scripts/math.mjs': FIXED_ADD, 'tests/e2e/math.spec.ts': 'spec\n' }
    )
    const skip = { run: false, mobile: false }
    expect(planTestRun({ cwd, env: eventEnv('pull_request', pullRequestFor(cwd)) })).toEqual(skip)
    expect(planTestRun({ cwd, env: { GITHUB_EVENT_NAME: 'merge_group' } })).toEqual(skip)
  })
})

// Why the real repo: the per-test names come from vitest's JSON report, which a fixture without
// node_modules cannot produce.
describe('runVitest', () => {
  it('reads each test of a file from the JSON report', () => {
    const statuses = runVitest(process.cwd(), ['config/scripts/fix-pr-proof-scope.test.mjs'])
    const file = statuses.get('config/scripts/fix-pr-proof-scope.test.mjs')
    expect(file.status).toBe('pass')
    expect(file.tests).toContainEqual({
      name: 'fix PR proof scope judges only conventional fix titles',
      status: 'pass'
    })
  }, 60_000)
})
