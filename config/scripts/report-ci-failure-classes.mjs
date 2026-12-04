#!/usr/bin/env node
/**
 * CLI wrapper: classifies a captured GitHub Actions run and writes the result to
 * the job summary plus workflow annotations. Takes payloads from disk so the
 * classification is reproducible off a saved run and needs no network here.
 *
 * Usage:
 *   node config/scripts/report-ci-failure-classes.mjs --run run.json --jobs jobs.json \
 *     [--gate-job <name>]... [--exclude-job <name>]...
 */

import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { classifyRunJobs } from './ci-failure-class.mjs'
import {
  renderAnnotations,
  renderJobSummary,
  renderUnclassifiable
} from './ci-failure-class-report.mjs'
import {
  collectWorkflowJobDefinitions,
  createJobDefinitionResolver
} from './ci-workflow-job-definitions.mjs'

const SINGLE_VALUE_FLAGS = ['run', 'jobs', 'workflows', 'summary', 'job-log-dir']
const REPEATABLE_FLAGS = { 'gate-job': 'gateJobNames', 'exclude-job': 'excludedJobNames' }

function parseArgs(argv) {
  const options = {
    workflows: '.github/workflows',
    summary: process.env.GITHUB_STEP_SUMMARY,
    gateJobNames: [],
    excludedJobNames: []
  }
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    if (!flag.startsWith('--')) {
      throw new Error(`Unexpected argument: ${flag}`)
    }
    const key = flag.slice(2)
    if (!SINGLE_VALUE_FLAGS.includes(key) && !(key in REPEATABLE_FLAGS)) {
      throw new Error(`Unknown flag: ${flag}`)
    }
    const value = argv[index + 1]
    if (value === undefined) {
      throw new Error(`Missing value for ${flag}`)
    }
    if (key in REPEATABLE_FLAGS) {
      options[REPEATABLE_FLAGS[key]].push(value)
    } else if (key === 'job-log-dir') {
      options.jobLogDir = value
    } else {
      options[key] = value
    }
    index += 1
  }
  if (!options.run || !options.jobs) {
    throw new Error('Both --run and --jobs are required')
  }
  return options
}

/** Missing is normal: logs are captured only for jobs that failed. */
function readJobLog(dir, jobId) {
  try {
    return readFileSync(join(dir, `${jobId}.txt`), 'utf8')
  } catch {
    return null
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function writeSummary(options, summary) {
  if (options.summary) {
    appendFileSync(options.summary, `${summary}\n`)
  } else {
    process.stdout.write(`${summary}\n`)
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  // A missing input is an API outage that outlasted the retries; this job never
  // gates, so it says so and stays green (ORCA-1570).
  const missingInputs = [
    [options.run, "this run's record"],
    [options.jobs, "this run's jobs listing"]
  ]
    .filter(([path]) => !existsSync(path))
    .map(([, label]) => label)
  if (missingInputs.length > 0) {
    const { annotation, summary } = renderUnclassifiable(missingInputs)
    process.stdout.write(`${annotation}\n`)
    writeSummary(options, summary)
    return
  }

  const run = readJson(options.run)
  const jobsPayload = readJson(options.jobs)
  const jobs = Array.isArray(jobsPayload) ? jobsPayload : (jobsPayload.jobs ?? [])

  const resolveJobDefinition = createJobDefinitionResolver(
    collectWorkflowJobDefinitions(options.workflows)
  )
  const classified = classifyRunJobs({
    run,
    jobs,
    resolveJobDefinition,
    gateJobNames: options.gateJobNames,
    excludedJobNames: options.excludedJobNames,
    readJobLog: options.jobLogDir ? (job) => readJobLog(options.jobLogDir, job.id) : null
  })

  for (const annotation of renderAnnotations(classified)) {
    process.stdout.write(`${annotation}\n`)
  }
  writeSummary(options, renderJobSummary(classified))
}

main()
