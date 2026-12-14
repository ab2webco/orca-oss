import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { resolvePullRequestDiffBase } from './git-pull-request-diff-base.mjs'
import { proveVerbatimPaths } from './upstream-verbatim.mjs'
import { renamesSinceBase } from './git-renames-since-base.mjs'

const TEMP_CONFIG = 'doctor.config.json'

function escapeGlob(file) {
  return file.replace(/[\\*?[\]{}()!+@]/g, '\\$&')
}

// Why a config and not a flag: react-doctor has no CLI ignore, so proven upstream copies reach it as
// ignore.files on top of the package.json rules, for this run only.
export function reactDoctorConfigSkipping(packageConfig, provenFiles) {
  const base = packageConfig ?? {}
  return {
    ...base,
    ignore: {
      ...base.ignore,
      files: [...(base.ignore?.files ?? []), ...[...provenFiles].sort().map(escapeGlob)]
    }
  }
}

// Why renames too: react-doctor diffs each path on its own, so a moved file reads as all new. Exact
// moves have nothing to check; partial ones stay measured line by line against their old path by the
// changed-code gate's React Doctor scan.
export function filesReactDoctorSkips(proven, renames) {
  return new Set([...proven, ...renames.exact, ...renames.partial.keys()])
}

export function main(root = process.cwd(), prove = proveVerbatimPaths) {
  const requestedBase =
    process.argv.slice(2).find((argument) => argument !== '--') ??
    process.env.ORCA_CODE_QUALITY_BASE ??
    'origin/main'
  const base = resolvePullRequestDiffBase(root, requestedBase)
  // Why here and not in the workflow: a caller that computes the base separately
  // can print one ref while this resolves another (ORCA-202).
  console.log(`React Doctor measures changed lines against ${base}`)

  const mergeBase = execFileSync('git', ['merge-base', base, 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000
  }).trim()
  const skipped = filesReactDoctorSkips(prove(root).proven, renamesSinceBase(root, mergeBase))
  const tempConfig = path.join(root, TEMP_CONFIG)
  if (skipped.size > 0) {
    if (readdirSync(root).some((name) => name.startsWith('doctor.config.'))) {
      console.error('A doctor.config file exists; fold its settings into package.json#reactDoctor.')
      return 1
    }
    const packageConfig = JSON.parse(
      readFileSync(path.join(root, 'package.json'), 'utf8')
    ).reactDoctor
    writeFileSync(
      tempConfig,
      `${JSON.stringify(reactDoctorConfigSkipping(packageConfig, skipped), null, 2)}\n`
    )
    console.log(`React Doctor skips ${skipped.size} proven upstream copy or moved file(s).`)
  }
  try {
    const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
    const result = spawnSync(
      pnpm,
      [
        'dlx',
        'react-doctor@0.9.1',
        '.',
        '--yes',
        '--scope',
        'lines',
        '--base',
        base,
        '--include-untracked',
        '--no-dead-code',
        '--no-supply-chain',
        '--no-telemetry',
        '--blocking',
        'error'
      ],
      { cwd: root, stdio: 'inherit' }
    )
    if (result.error) {
      throw result.error
    }
    return result.status ?? 1
  } finally {
    if (skipped.size > 0 && existsSync(tempConfig)) {
      rmSync(tempConfig)
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main())
}
