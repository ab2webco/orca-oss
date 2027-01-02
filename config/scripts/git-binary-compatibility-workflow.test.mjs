import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

describe('Git binary compatibility PR gate', () => {
  it('runs the real-binary contract at each compatibility boundary', () => {
    const workflow = parse(readFileSync('.github/workflows/pr.yml', 'utf8'))
    const step = workflow.jobs.git_compatibility.steps.find(
      (candidate) => candidate.name === 'Verify Git binary compatibility matrix'
    )

    expect(step?.run).toContain('git-2.25.5.tar.gz')
    expect(step?.run).toContain('41662c52fc16fec4963bfc41075e71f8ead6b5e386797eb6f9a1111ff95a8ddf')
    expect(step?.run).toContain('ORCA_GIT_COMPAT_BINARY="$source/git"')
    expect(step?.run).toContain(
      '"sha256:37088a64dbc2b87bd6df18dd10949b3391f63dd04c215bfef4f61c5e2015fc50|2.38.1"'
    )
    expect(step?.run).toContain(
      '"sha256:c0280cf9572316299b08544065d3bf35db65043d5e3963982ec50647d2746e26|2.49.1"'
    )
    // Why: a bare `docker pull alpine/git:…` depends on Docker Hub alone (ORCA-1784).
    expect(step?.run).not.toMatch(/docker pull/)
    expect(step?.run).toContain(
      'image="$(bash config/scripts/pull-git-compat-image.sh alpine/git "$digest")" || exit 1'
    )
    expect(step?.run).toContain('ORCA_GIT_COMPAT_IMAGE="$image"')
    expect(step?.run).toContain('src/shared/git-binary-compatibility.test.ts')
    expect(step?.run).toContain('-j"$(nproc)"')
    // Why: 2.25.5 does not parse as C23, gcc 15's default on ubuntu-26.04.
    expect(workflow.jobs.git_compatibility['runs-on']).toBe('ubuntu-26.04')
    expect(step?.run).toContain('CFLAGS="-g -O2 -Wall -std=gnu17"')
    expect(step?.run).toContain('pids+=("$!")')
    expect(step?.run).toContain('wait "$pid" || status=1')
  })

  it('starts no container suite until the Git 2.25.5 build has finished', () => {
    const workflow = parse(readFileSync('.github/workflows/pr.yml', 'utf8'))
    const run = workflow.jobs.git_compatibility.steps.find(
      (candidate) => candidate.name === 'Verify Git binary compatibility matrix'
    ).run

    // Why (ORCA-1589): both image suites' first docker run stalled while make held the runner.
    const buildEnd = run.indexOf('wait "$build_pid" || exit 1')
    expect(run.indexOf('make -C "$source"')).toBeGreaterThanOrEqual(0)
    expect(run.indexOf('make -C "$source"')).toBeLessThan(buildEnd)
    expect(run.indexOf('ORCA_GIT_COMPAT_IMAGE="$image"')).toBeGreaterThan(buildEnd)
    expect(run.indexOf('ORCA_GIT_COMPAT_BINARY="$source/git"')).toBeGreaterThan(buildEnd)
    // The pulls are not container starts, so they still overlap the build.
    expect(run.indexOf('pull-git-compat-image.sh')).toBeLessThan(buildEnd)
  })
})
