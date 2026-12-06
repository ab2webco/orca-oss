import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { scanWeakenedAssertions } from './check-fix-pr-proof.mjs'
import { findWeakenedAssertions, formatWeakened, parseUnifiedDiff } from './weakened-assertions.mjs'

/** A `git diff -U0` of one modified file with one hunk at base line 10, head line 10. */
function modified(path, removed, added) {
  return [
    `diff --git a/${path} b/${path}`,
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -10,${removed.length} +10,${added.length} @@`,
    ...removed.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`)
  ].join('\n')
}

const scan = (...diffs) => findWeakenedAssertions(parseUnifiedDiff(diffs.join('\n')))
const kinds = (result) => result.findings.map((finding) => finding.kind)

describe('weakened assertion scan', () => {
  it('flags a removed expect at its base line', () => {
    const result = scan(modified('a.test.ts', ['  expect(a).toBe(1)', '  expect(b).toBe(2)'], []))
    expect(result.findings).toEqual([
      {
        path: 'a.test.ts',
        line: 10,
        side: 'base',
        kind: 'removed expect',
        text: 'expect(a).toBe(1)'
      },
      {
        path: 'a.test.ts',
        line: 11,
        side: 'base',
        kind: 'removed expect',
        text: 'expect(b).toBe(2)'
      }
    ])
  })

  it.each([
    ['expect(a).toEqual({ id: 1 })', 'expect(a).toBeDefined()'],
    ['expect(list.length).toBe(3)', 'expect(list.length).toBeGreaterThan(0)'],
    ["expect(() => run()).toThrow('bad input')", 'expect(() => run()).toThrow()'],
    ["expect(spy).toHaveBeenCalledWith('x')", 'expect(spy).toHaveBeenCalled()'],
    ['expect(a).toBe(3)', 'expect(a).not.toBe(4)'],
    ["expect(spy).toHaveBeenCalledWith('x')", 'expect(spy).toHaveBeenCalledWith(expect.anything())']
  ])('flags %s loosened to %s', (before, after) => {
    const result = scan(modified('a.test.ts', [before], [after]))
    expect(result.findings).toEqual([
      { path: 'a.test.ts', line: 10, side: 'head', kind: 'loosened matcher', text: after }
    ])
  })

  it.each([
    ['expect(a).toBe(1)', 'expect(a).toBe(2)'],
    ['expect(a).toBeDefined()', 'expect(a).toEqual({ id: 1 })'],
    ['expect(a).not.toBeNull()', 'expect(a).toBeTruthy()'],
    // An inverted expectation changes behaviour; it does not loosen it.
    ["expect(spy).toHaveBeenCalledWith('tab', undefined)", 'expect(spy).not.toHaveBeenCalled()'],
    // A different subject is a rewrite, not a loosening of the old line.
    ['expect(detail.textContent).toContain(TEXT)', 'expect(screen.getByText(TEXT)).toBeTruthy()']
  ])('does not flag %s changed to %s', (before, after) => {
    expect(scan(modified('a.test.ts', [before], [after])).findings).toEqual([])
  })

  it.each([
    "it.skip('works', () => {",
    "test.todo('works')",
    "it.skipIf(isWindows)('works', () => {",
    "xit('works', () => {"
  ])('flags a test changed to %s', (line) => {
    expect(kinds(scan(modified('a.test.ts', ["it('works', () => {"], [line])))).toEqual([
      'skipped or todo'
    ])
  })

  // Why: a test moved or renamed between files removes its expects in one place and adds them
  // in another; reading that as weakening would make every refactor need an exemption.
  it('does not flag a test moved to another file', () => {
    const moved = ["it('works', () => {", '  expect(a).toBe(1)', '})']
    const result = scan(
      modified('a.test.ts', moved, []),
      'diff --git a/b.test.ts b/b.test.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/b.test.ts',
      '@@ -0,0 +1,3 @@',
      ...moved.map((line) => `+    ${line}`)
    )
    expect(result.findings).toEqual([])
  })

  it('does not flag an expect rewritten in another hunk of the same file', () => {
    const result = scan(
      modified('a.test.ts', ['        expect(got).toBe(want)'], []),
      '@@ -40,0 +39,1 @@',
      '+  expect(diverged).toEqual([])'
    )
    expect(result.findings).toEqual([])
  })

  it('lists a deleted test file without blocking on it', () => {
    const result = scan(
      'diff --git a/gone.test.ts b/gone.test.ts',
      'deleted file mode 100644',
      '--- a/gone.test.ts',
      '+++ /dev/null',
      '@@ -1,2 +0,0 @@',
      "-it.skip('x', () => {",
      '-  expect(a).toBe(1)'
    )
    expect(result).toEqual({ findings: [], deleted: ['gone.test.ts'] })
  })

  it('names each finding with file:line and asks for the exemption line', () => {
    const result = scan(modified('a.test.ts', ['expect(a).toBe(1)'], []))
    const text = formatWeakened(result, null)
    expect(text).toContain('Failed: 1 weakened assertion(s).')
    expect(text).toContain('- `a.test.ts:10 (base)` removed expect: `expect(a).toBe(1)`')
    expect(formatWeakened(result, 'ported suite')).toContain('Exempt: ported suite')
  })
})

describe('weakened assertion scan against a fixture repo', () => {
  const repos = []
  afterEach(() => {
    for (const repo of repos.splice(0)) {
      rmSync(repo, { recursive: true, force: true })
    }
  })
  const env = {
    ...process.env,
    GITHUB_EVENT_NAME: '',
    GITHUB_STEP_SUMMARY: '',
    GIT_AUTHOR_NAME: 'fixture',
    GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'fixture',
    GIT_COMMITTER_EMAIL: 'fixture@example.invalid'
  }
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env })
  function commit(cwd, message, files) {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(cwd, path)), { recursive: true })
      writeFileSync(join(cwd, path), text)
    }
    git(cwd, 'add', '-A')
    git(cwd, 'commit', '-q', '-m', message)
  }

  /** `main` has two tests in one file; the PR moves one to a new file and drops an expect. */
  function fixtureRepo() {
    const cwd = mkdtempSync(join(tmpdir(), 'weakened-assertions-fixture-'))
    repos.push(cwd)
    git(cwd, 'init', '-q')
    git(cwd, 'symbolic-ref', 'HEAD', 'refs/heads/main')
    commit(cwd, 'base', {
      'src/math.test.ts': [
        "it('adds', () => {",
        '  expect(add(1, 2)).toBe(3)',
        '  expect(add(0, 0)).toBe(0)',
        '})',
        "it('subtracts', () => {",
        '  expect(sub(3, 2)).toBe(1)',
        '})',
        ''
      ].join('\n')
    })
    git(cwd, 'checkout', '-q', '-b', 'pr')
    commit(cwd, 'refactor: split the math tests', {
      'src/math.test.ts': ["it('adds', () => {", '  expect(add(1, 2)).toBe(3)', '})', ''].join(
        '\n'
      ),
      'src/sub.test.ts': ["it('subtracts', () => {", '  expect(sub(3, 2)).toBe(1)', '})', ''].join(
        '\n'
      )
    })
    return cwd
  }

  it('flags the dropped expect and not the moved test', () => {
    const result = scanWeakenedAssertions(fixtureRepo(), 'main')
    expect(result.findings).toEqual([
      {
        path: 'src/math.test.ts',
        line: 3,
        side: 'base',
        kind: 'removed expect',
        text: 'expect(add(0, 0)).toBe(0)'
      }
    ])
  })

  it('fails a non-fix PR with a weakened assertion unless the body exempts it', () => {
    const cwd = fixtureRepo()
    const script = fileURLToPath(new URL('./check-fix-pr-proof.mjs', import.meta.url))
    const run = (...args) =>
      spawnSync(
        process.execPath,
        [script, '--base', 'main', '--title', 'refactor: split', ...args],
        {
          cwd,
          env,
          encoding: 'utf8'
        }
      )
    const blocked = run()
    expect(blocked.status).toBe(1)
    expect(blocked.stdout).toContain('`src/math.test.ts:3 (base)` removed expect')
    // The fixture has no vitest, so the report-only base run errors and still never fails the job.
    expect(blocked.stdout).toContain('Report only, not a fix PR: the base run failed')
    expect(run('--body', 'Fix-proof exemption: the zero case is covered elsewhere').status).toBe(0)
  })
})
