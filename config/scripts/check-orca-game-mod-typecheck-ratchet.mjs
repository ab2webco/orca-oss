import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import {
  diffAgainstBaseline,
  parseBaseline,
  parseErrorCounts,
  totalOf
} from './check-tests-typecheck-ratchet.mjs'

// Ratchet gate for the orca-game mod's typecheck (ORCA-1083), per file and shrink-only like the
// tests/ ratchet it reuses. Two projects: the mod's own config, and the specs that import app
// sources or Node, checked with the app's settings, since under the mod's (no DOM, no Node, `h` JSX)
// those app files reported 786 errors their own projects do not.

const MOD_DIR = 'resources/claude-plugins/orca-game'
const MOD_PROJECT = `${MOD_DIR}/tsconfig.json`
const APP_SPECS_PROJECT = 'config/tsconfig.orca-game-app-specs.json'
const BASELINE_PATH = 'config/orca-game-mod-typecheck-baseline.txt'
const DECLARATIONS = `${MOD_DIR}/.claude-plugin/types/claude-code/index.d.ts`

/** The app-importing specs the mod config excludes and the app-specs config does not include. */
export function unpairedAppSpecs(modConfig, appSpecsConfig) {
  const included = new Set(
    appSpecsConfig.include.map((entry) => path.posix.normalize(`config/${entry}`))
  )
  return (modConfig.exclude ?? [])
    .map((entry) => `${MOD_DIR}/${entry}`)
    .filter((spec) => !included.has(spec))
}

export function formatBaseline(counts) {
  const header = [
    '# Per-file TypeScript error counts of the orca-game mod typecheck (ORCA-1083):',
    `# ${MOD_PROJECT} and ${APP_SPECS_PROJECT}.`,
    '# This is a RATCHET: counts may only SHRINK, and a file may only leave the list.',
    '# Do NOT raise a number or add a file to get CI green: fix the error instead.',
    '# Record a fix with: node config/scripts/check-orca-game-mod-typecheck-ratchet.mjs --write',
    ''
  ]
  const rows = [...counts.entries()]
    .filter(([, count]) => count > 0)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([file, count]) => `${count} ${file}`)
  return `${[...header, ...rows].join('\n')}\n`
}

function runProject(root, project) {
  const tsc = process.platform === 'win32' ? 'tsc.cmd' : 'tsc'
  const result = spawnSync(
    path.join(root, 'node_modules', '.bin', tsc),
    ['--noEmit', '-p', project],
    {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      shell: process.platform === 'win32'
    }
  )
  if (result.error) {
    throw result.error
  }
  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`
}

function readJson(root, file) {
  return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
}

function fail(lines) {
  for (const line of lines) {
    console.error(line)
  }
  process.exit(1)
}

function main() {
  const root = process.cwd()
  if (!fs.existsSync(path.join(root, DECLARATIONS))) {
    // Why refuse: without the declarations every `claude-code` import fails, and the count is noise.
    fail([
      `::error::${DECLARATIONS} is missing.`,
      'Write it first: node config/scripts/write-claude-mod-types.mjs (or load the mod once with',
      `claude --plugin-dir ${MOD_DIR} in an interactive session).`
    ])
  }
  const unpaired = unpairedAppSpecs(readJson(root, MOD_PROJECT), readJson(root, APP_SPECS_PROJECT))
  if (unpaired.length > 0) {
    fail([
      `::error::Excluded from ${MOD_PROJECT} but not included in ${APP_SPECS_PROJECT}:`,
      ...unpaired.map((spec) => `  ${spec}`)
    ])
  }

  const current = parseErrorCounts(
    [MOD_PROJECT, APP_SPECS_PROJECT].map((project) => runProject(root, project)).join('\n')
  )
  const total = totalOf(current)
  if (process.argv.includes('--write')) {
    fs.writeFileSync(path.join(root, BASELINE_PATH), formatBaseline(current))
    console.log(`Wrote ${BASELINE_PATH}: ${total} error(s) across ${current.size} file(s).`)
    return
  }

  const baseline = parseBaseline(fs.readFileSync(path.join(root, BASELINE_PATH), 'utf8'))
  const { regressions, improvements } = diffAgainstBaseline(current, baseline)
  if (regressions.length > 0) {
    fail([
      ...regressions.map(
        ({ file, count, allowed }) =>
          `::error file=${file}::${count} TypeScript error(s), baseline allows ${allowed}`
      ),
      `New orca-game mod type errors: ${total} now, baseline allows ${totalOf(baseline)}.`,
      `Reproduce: npx tsc --noEmit -p ${MOD_PROJECT} && npx tsc --noEmit -p ${APP_SPECS_PROJECT}`,
      `A src/ file here means a mod spec now imports app code or Node: exclude that spec in ${MOD_PROJECT}`,
      `and include it in ${APP_SPECS_PROJECT}. Otherwise fix the error; never raise the baseline.`
    ])
  }
  if (improvements.length > 0) {
    fail([
      ...improvements.map(
        ({ file, count, allowed }) =>
          `::error file=${file}::${count} error(s) now, baseline still allows ${allowed}`
      ),
      'The baseline may only shrink, so it has to record the errors you fixed:',
      'node config/scripts/check-orca-game-mod-typecheck-ratchet.mjs --write'
    ])
  }
  console.log(
    `orca-game mod typecheck ratchet OK: ${total} known error(s) across ${current.size} file(s) ` +
      'still to fix; the baseline blocks any new one.'
  )
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main()
}
