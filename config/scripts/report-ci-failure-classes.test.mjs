// The reporter CLI when an API input never loaded: the wrapper leaves no file
// after a sustained outage (ORCA-1570), and the job must say so, not go red.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const reporter = resolve(import.meta.dirname, 'report-ci-failure-classes.mjs')
const fixture = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, 'fixtures/ci-failure-class/run-31654278963.json'),
    'utf8'
  )
)

function report({ run, jobs }) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-failure-class-'))
  const runPath = join(dir, 'ci-run.json')
  const jobsPath = join(dir, 'ci-jobs.json')
  const summaryPath = join(dir, 'summary.md')
  if (run) {
    writeFileSync(runPath, JSON.stringify(run))
  }
  if (jobs) {
    writeFileSync(jobsPath, JSON.stringify(jobs))
  }
  writeFileSync(summaryPath, '')
  const result = spawnSync(
    process.execPath,
    [reporter, '--run', runPath, '--jobs', jobsPath, '--summary', summaryPath],
    { encoding: 'utf8' }
  )
  return { result, summary: readFileSync(summaryPath, 'utf8') }
}

describe('report-ci-failure-classes', () => {
  it('stays green and says it could not classify when the jobs listing never loaded', () => {
    const { result, summary } = report({ run: fixture.run })
    expect(result.status, result.stderr).toBe(0)
    expect(summary).toContain('Could not classify')
    expect(summary).toContain("this run's jobs listing")
    expect(result.stdout).toMatch(/^::warning title=ci failure class: could not classify::/m)
  })

  it('names both inputs when neither loaded', () => {
    const { result, summary } = report({})
    expect(result.status, result.stderr).toBe(0)
    expect(summary).toContain("this run's record")
    expect(summary).toContain("this run's jobs listing")
  })

  it('still classifies when both inputs loaded', () => {
    const { result, summary } = report({ run: fixture.run, jobs: { jobs: fixture.jobs } })
    expect(result.status, result.stderr).toBe(0)
    expect(summary).not.toContain('Could not classify')
    expect(summary).toContain('| Job | Class |')
  })
})
