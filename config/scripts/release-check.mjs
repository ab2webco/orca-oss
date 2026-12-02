#!/usr/bin/env node
// `pnpm release:check`: what to test in a release, built from the PRs merged since the last
// final lab tag, before the owner tests it (ORCA-1339). See docs/reference/release-check.md.
import { execFileSync } from 'node:child_process'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { parseArgs as parseNodeArgs } from 'node:util'
import { readRange } from './release-check-range.mjs'
import { buildReport, renderMarkdown, renderWhatToTest } from './release-check-report.mjs'

const SECTIONS = ['all', 'what-to-test']

export function parseArgs(argv) {
  const { values } = parseNodeArgs({
    args: argv,
    options: {
      from: { type: 'string' },
      to: { type: 'string' },
      repo: { type: 'string' },
      section: { type: 'string' },
      json: { type: 'boolean' }
    }
  })
  const section = values.section ?? 'all'
  if (!SECTIONS.includes(section)) {
    throw new Error(`--section must be one of ${SECTIONS.join(', ')}, not "${section}".`)
  }
  return {
    from: values.from,
    to: values.to ?? 'HEAD',
    repo: values.repo,
    section,
    json: values.json === true
  }
}

export function repoFromRemote(url) {
  const match = /github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.trim())
  return match ? `${match[1]}/${match[2]}` : null
}

const QUERY_FIELDS = 'body files(first: 100) { nodes { path } }'

// Why batches in one query: the gh budget is shared by the whole team, and a release spans ~200 PRs.
export function fetchPrs({ repo, numbers, run, batchSize = 40, warn = () => {} }) {
  const [owner, name] = repo.split('/')
  const unique = [...new Set(numbers)]
  const prs = new Map()
  for (let start = 0; start < unique.length; start += batchSize) {
    const batch = unique.slice(start, start + batchSize)
    const aliases = batch
      .map((number) => `p${number}: pullRequest(number: ${number}) { ${QUERY_FIELDS} }`)
      .join(' ')
    const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${aliases} } }`
    try {
      const output = run([
        'api',
        'graphql',
        '-f',
        `query=${query}`,
        '-f',
        `owner=${owner}`,
        '-f',
        `name=${name}`
      ])
      const repository = JSON.parse(output).data?.repository ?? {}
      for (const number of batch) {
        const pr = repository[`p${number}`]
        if (pr) {
          prs.set(number, {
            body: pr.body ?? null,
            files: (pr.files?.nodes ?? []).map((one) => one.path)
          })
        }
      }
    } catch (error) {
      warn(
        `Could not read PRs ${batch.join(', ')}: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }
  return prs
}

function gh(args) {
  try {
    return execFileSync('gh', args, {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']
    })
  } catch (error) {
    // Why: gh exits 1 when one alias names no PR, yet its stdout still holds the others' data.
    if (typeof error?.stdout === 'string' && error.stdout.includes('"data"')) {
      return error.stdout
    }
    throw error
  }
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  const cwd = process.cwd()
  const repo =
    options.repo ??
    repoFromRemote(execFileSync('git', ['remote', 'get-url', 'origin'], { cwd, encoding: 'utf8' }))
  if (!repo) {
    throw new Error(
      'Could not tell the GitHub repo from the origin remote; pass --repo owner/name.'
    )
  }
  const range = readRange(cwd, { from: options.from, to: options.to })
  const numbers = range.entries.map((entry) => entry.pr).filter((number) => number !== null)
  const prs = fetchPrs({
    repo,
    numbers,
    run: gh,
    warn: (text) => process.stderr.write(`${text}\n`)
  })
  const report = buildReport({ range, prs, repo })
  const text = options.json
    ? `${JSON.stringify(report, null, 2)}\n`
    : options.section === 'what-to-test'
      ? `${renderWhatToTest(report)}\n`
      : renderMarkdown(report)
  process.stdout.write(text)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main()
  } catch (error) {
    process.stderr.write(
      `release-check: ${error instanceof Error ? error.message : String(error)}\n`
    )
    process.exitCode = 1
  }
}
