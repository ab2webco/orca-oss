import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

// Wiring only. The classifier's behaviour is proven against recorded API
// payloads in ci-failure-class.test.mjs; this file just guards the four workflow
// settings the reporter cannot work without.
const workflow = parse(readFileSync('.github/workflows/pr.yml', 'utf8'))
const reporter = workflow.jobs.ci_failure_class

describe('the CI failure-class reporter job', () => {
  it('runs even when the jobs it reports on failed or were cancelled', () => {
    expect(reporter.if).toBe('always()')
  })

  it('waits for the E2E lane, whose timeouts are the case that opened ORCA-215', () => {
    expect(reporter.needs).toContain('e2e')
    expect(reporter.needs).toContain('verify')
  })

  it('asks for the actions:read scope the jobs API needs', () => {
    expect(reporter.permissions).toEqual({ contents: 'read', actions: 'read' })
    // The workflow default stays read-only; the scope is granted per job.
    expect(workflow.permissions).toEqual({ contents: 'read' })
  })

  it('is not part of the merge gate', () => {
    expect(workflow.jobs.verify.needs).not.toContain('ci_failure_class')
  })

  it('names `verify` as a gate and excludes itself, using the names the API reports', () => {
    const command = reporter.steps.at(-1).run
    expect(command).toContain('--gate-job verify')
    // The API reports a job by its rendered `name`, not its key.
    expect(command).toContain(`--exclude-job '${reporter.name}'`)
    expect(workflow.jobs.verify.name ?? 'verify').toBe('verify')
  })

  // Why: one GitHub 502 on these calls turned PR #521 red with every test green (ORCA-659).
  it('reads both API inputs through the bounded retry, never bare gh api', () => {
    const capture = reporter.steps.find((step) => step.name === "Capture this run's jobs")
    const calls = capture.run.match(/gh-api-with-retry\.mjs[^\n]*/g) ?? []
    expect(calls).toHaveLength(2)
    expect(calls[0]).toContain('"$RUN_PATH"')
    expect(calls[1]).toContain('--paginate "$RUN_PATH/jobs?per_page=100"')
    expect(capture.run).not.toMatch(/^\s*gh api/m)
  })
})

// Runs the job's own shell steps against a fake `gh`. Run 47231633917's jobs
// listing answered 502 for ~40 minutes while the run record loaded, and the
// capture step's exit 1 turned this non-gating job red (ORCA-1570).
describe.skipIf(process.platform === 'win32')('the reporter job during a jobs-API outage', () => {
  function runJobSteps(jobsAnswer) {
    const dir = mkdtempSync(join(tmpdir(), 'ci-failure-class-job-'))
    const bin = join(dir, 'bin')
    mkdirSync(bin)
    writeFileSync(
      join(bin, 'gh'),
      `#!/usr/bin/env bash
case "$*" in
  *"/jobs?"*) ${jobsAnswer} ;;
  *) echo '{"id":1,"conclusion":null,"status":"in_progress"}' ;;
esac
`
    )
    chmodSync(join(bin, 'gh'), 0o755)
    const summary = join(dir, 'summary.md')
    writeFileSync(summary, '')
    const env = {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH}`,
      GH_TOKEN: 'unused',
      RUN_PATH: 'repos/o/r/actions/runs/1',
      RUNNER_TEMP: dir,
      GITHUB_STEP_SUMMARY: summary,
      ORCA_TRANSIENT_RETRY_BACKOFF_MS: '0,0,0'
    }
    const steps = reporter.steps
      .filter((step) => step.run)
      .map((step) => {
        const script = step.run.replaceAll('${{ github.repository }}', 'o/r')
        // GitHub's default for a `run:` step on Linux is `bash -e {0}`.
        const result = spawnSync('bash', ['-e', '-c', script], { env, encoding: 'utf8' })
        return { name: step.name, status: result.status, stderr: result.stderr }
      })
    return { steps, summary: readFileSync(summary, 'utf8') }
  }

  it('keeps every step green and reports that it could not classify', () => {
    const { steps, summary } = runJobSteps(`echo 'gh: Server Error (HTTP 502)' >&2; exit 1`)
    expect(steps.map((step) => step.name)).toEqual([
      "Capture this run's jobs",
      'Capture logs for failed jobs',
      'Report CI failure classes'
    ])
    for (const step of steps) {
      expect({ name: step.name, status: step.status }, step.stderr).toEqual({
        name: step.name,
        status: 0
      })
    }
    expect(summary).toContain('Could not classify')
    expect(summary).toContain("this run's jobs listing")
  })

  it('still classifies when the jobs listing loads', () => {
    const { steps, summary } = runJobSteps('true')
    expect(steps.every((step) => step.status === 0)).toBe(true)
    expect(summary).toContain('Every job in this run succeeded.')
  })
})
