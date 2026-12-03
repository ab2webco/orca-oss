#!/usr/bin/env node
// `pnpm release:check` (ORCA-1339): see docs/reference/release-check.md.
import { execFile, execFileSync } from 'node:child_process'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { parseArgs as parseNodeArgs } from 'node:util'
import { orcaCliCommand } from './merged-worktree-close.mjs'
import { readEscapes } from './release-check-escapes.mjs'
import { parityReport, readParityAt } from './release-check-parity.mjs'
import { unfinishedPlans } from './release-check-plane.mjs'
import { mergedPrTickets, parseSubject, readRange } from './release-check-range.mjs'
import {
  buildReport,
  renderEscapes,
  renderMarkdown,
  renderWhatToTest
} from './release-check-report.mjs'

const SECTIONS = ['all', 'what-to-test', 'escapes']
const STRING = { type: 'string' }

export function parseArgs(argv) {
  const { values } = parseNodeArgs({
    args: argv,
    options: {
      from: STRING,
      to: STRING,
      repo: STRING,
      section: STRING,
      json: { type: 'boolean' },
      'no-plane': { type: 'boolean' }
    }
  })
  const { from, to = 'HEAD', repo, section = 'all', json = false } = values
  const plane = !values['no-plane'] && section !== 'what-to-test'
  if (!SECTIONS.includes(section)) {
    throw new Error(`--section must be one of ${SECTIONS.join(', ')}, not "${String(section)}".`)
  }
  if (section === 'escapes' && !plane) {
    throw new Error('--section escapes reads Plane, so it cannot run with --no-plane.')
  }
  return { from, to, repo, section, json, plane }
}

export function repoFromRemote(url) {
  const match = /github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(url.trim())
  return match ? `${match[1]}/${match[2]}` : null
}

const messageOf = (error) => (error instanceof Error ? error.message : String(error))

// Why batches of aliases in one query: the gh budget is shared by the whole team.
export function fetchPrs({ repo, numbers, run, batchSize = 40, warn = () => {} }) {
  const [owner, name] = repo.split('/')
  const unique = [...new Set(numbers)]
  const prs = new Map()
  for (let start = 0; start < unique.length; start += batchSize) {
    const batch = unique.slice(start, start + batchSize)
    const aliases = batch.map(
      (n) => `p${n}: pullRequest(number: ${n}) { body files(first: 100) { nodes { path } } }`
    )
    const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${aliases.join(' ')} } }`
    const args = ['-f', `query=${query}`, '-f', `owner=${owner}`, '-f', `name=${name}`]
    try {
      const repository = JSON.parse(run(['api', 'graphql', ...args])).data?.repository ?? {}
      for (const number of batch) {
        const pr = repository[`p${number}`]
        const files = (pr?.files?.nodes ?? []).map((one) => one.path)
        if (pr) {
          prs.set(number, { body: pr.body ?? null, files })
        }
      }
    } catch (error) {
      warn(`Could not read PRs ${batch.join(', ')}: ${messageOf(error)}`)
    }
  }
  return prs
}

function gh(args) {
  try {
    return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 1 << 26, stdio: 'pipe' })
  } catch (error) {
    // Why: gh exits 1 when one alias names no PR, yet its stdout still holds the others' data.
    if (typeof error?.stdout === 'string' && error.stdout.includes('"data"')) {
      return error.stdout
    }
    throw error
  }
}

function cliError(stdout) {
  try {
    return JSON.parse(stdout).error?.message ?? null
  } catch {
    return null
  }
}

function orcaRunner(command) {
  return (args) =>
    new Promise((resolve, reject) => {
      const options = { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 60_000 }
      execFile(command, args, options, (error, stdout, stderr) => {
        const reason = cliError(stdout) ?? String(stderr).trim().split('\n').at(-1)
        if (error) {
          reject(new Error(reason || error.message))
        } else {
          resolve(stdout)
        }
      })
    })
}

// Why only in Orca's terminals or with ORCA_CLI_COMMAND: Plane is read through the person's login.
function planeRunner(warn) {
  const command = orcaCliCommand(process.env)
  if (!command) {
    warn('No Orca CLI here (set ORCA_CLI_COMMAND), so Plane was not read.')
    return null
  }
  return orcaRunner(command)
}

// Why recent history too: a range just after a release names no ticket, yet escapes stay open.
function escapesOf(range, ticketIds, runOrca) {
  const git = (args) => execFileSync('git', args, { encoding: 'utf8' })
  const since = git(['log', '-1', '--format=%cI', range.from]).trim()
  const recent = git(['log', '-200', '--pretty=%s', range.to]).split('\n').map(parseSubject)
  const ids = [...ticketIds, ...recent.flatMap((one) => one.tickets)]
  const keys = [...new Set(ids.map((id) => id.split('-')[0]))]
  return readEscapes({ runOrca, keys, from: range.from, since })
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const origin = () => execFileSync('git', ['remote', 'get-url', 'origin'], { encoding: 'utf8' })
  const repo = options.repo ?? repoFromRemote(origin())
  if (!repo) {
    throw new Error('Could not tell the GitHub repo from origin; pass --repo owner/name.')
  }
  const range = readRange(process.cwd(), options)
  const numbers = range.entries.map((entry) => entry.pr).filter((number) => number !== null)
  const warn = (line) => process.stderr.write(`${line}\n`)
  const ticketIds = [...new Set(range.entries.flatMap((entry) => entry.tickets))]
  const runOrca = options.plane ? planeRunner(warn) : null
  const escapes = runOrca ? await escapesOf(range, ticketIds, runOrca) : null
  if (options.section === 'escapes') {
    const out = options.json ? JSON.stringify(escapes, null, 2) : renderEscapes(escapes).join('\n')
    process.stdout.write(`${out}\n`)
    return
  }
  const prs = fetchPrs({ repo, numbers, run: gh, warn })
  const mergedPrs = runOrca ? mergedPrTickets(process.cwd(), range.to) : null
  const plans = runOrca ? await unfinishedPlans({ ids: ticketIds, mergedPrs, runOrca }) : null
  const parity = parityReport({
    before: readParityAt(process.cwd(), range.from),
    after: readParityAt(process.cwd(), range.to)
  })
  const report = buildReport({ range, prs, repo, plans, parity, escapes })
  if (options.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  } else if (options.section === 'what-to-test') {
    process.stdout.write(`${renderWhatToTest(report)}\n`)
  } else {
    process.stdout.write(renderMarkdown(report))
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    process.stderr.write(`release-check: ${messageOf(error)}\n`)
    process.exitCode = 1
  })
}
