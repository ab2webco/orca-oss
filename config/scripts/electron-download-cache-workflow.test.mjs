import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const projectDir = resolve(import.meta.dirname, '../..')
const RESTORE = './.github/actions/restore-electron-download-cache'
const GLIBC_FLOOR = './.github/actions/build-native-at-glibc-floor'

const stepText = (step) => [step.run, step.with?.command].filter(Boolean).join('\n')
const usesAction = (step, action) => step.uses === action

// The root postinstall (rebuild-native-deps.mjs) downloads Electron, so any install that runs
// scripts reaches github.com before ensure-native-runtime does.
function downloadsElectron(step) {
  const text = stepText(step)
  if (
    /ensure-native-runtime\.mjs --runtime=electron|install-electron-package-binary\.mjs/.test(text)
  ) {
    return true
  }
  if (usesAction(step, GLIBC_FLOOR)) {
    return true
  }
  if (/\bpnpm install\b/.test(text) && !text.includes('--ignore-scripts')) {
    return true
  }
  if (usesAction(step, './.github/actions/pnpm-install')) {
    const args = step.with?.args ?? '--frozen-lockfile'
    const directory = step.with?.['working-directory'] ?? '.'
    return directory === '.' && !args.includes('--ignore-scripts')
  }
  return false
}

const restoresCache = (step) => usesAction(step, RESTORE) || usesAction(step, GLIBC_FLOOR)

function stepLists() {
  const lists = []
  const workflowDir = join(projectDir, '.github/workflows')
  for (const file of readdirSync(workflowDir).filter((name) => /\.ya?ml$/.test(name))) {
    const workflow = parse(readFileSync(join(workflowDir, file), 'utf8'))
    for (const [jobName, job] of Object.entries(workflow?.jobs ?? {})) {
      lists.push([`${file} ${jobName}`, job.steps ?? [], JSON.stringify(job)])
    }
  }
  const actionDir = join(projectDir, '.github/actions')
  for (const action of readdirSync(actionDir)) {
    let text
    try {
      text = readFileSync(join(actionDir, action, 'action.yml'), 'utf8')
    } catch {
      continue
    }
    const steps = parse(text).runs?.steps ?? []
    lists.push([`action ${action}`, steps, JSON.stringify(steps)])
  }
  return lists
}

// Jobs that prepare the Electron runtime through ensure-native-runtime or the package-binary
// installer: packaging, lab release, release-cut and the Electron unit-test jobs (ORCA-1579).
// The job text includes matrix values, where release-cut keeps its release command.
const electronRuntimeJobs = stepLists()
  .filter(
    ([, steps, text]) =>
      /ensure-native-runtime\.mjs --runtime=electron|install-electron-package-binary\.mjs/.test(
        text
      ) || steps.some((step) => usesAction(step, GLIBC_FLOOR))
  )
  .map(([name, steps]) => [name, steps])

describe('Electron download cache in CI', () => {
  it('finds the packaging, lab release and release-cut paths', () => {
    const names = electronRuntimeJobs.map(([name]) => name)
    expect(names).toEqual(
      expect.arrayContaining([
        'pr.yml package_windows',
        'lab-release.yml mac',
        'lab-release.yml linux',
        'lab-release.yml windows',
        'release-cut.yml build',
        'release-mac-build.yml build-mac',
        'win-crash-survival-e2e.yml crash-survival',
        'win-update-survival-e2e.yml survival',
        'windows-signing-rehearsal.yml rehearse',
        'action verify-packaged-plugin-seal'
      ])
    )
  })

  // Why: the v1 Windows keys held a 253-byte empty cache, because pr.yml restored it only after
  // a scripted install had already downloaded Electron into a temp dir (ORCA-1579).
  it.each(electronRuntimeJobs)(
    'restores the cache before %s first downloads Electron',
    (_name, steps) => {
      const firstDownload = steps.findIndex(downloadsElectron)
      const firstRestore = steps.findIndex(restoresCache)
      expect(firstRestore).toBeGreaterThan(-1)
      expect(firstRestore).toBeLessThanOrEqual(firstDownload)
    }
  )

  it('keys the cache on the lockfile version so it can run before pnpm install', () => {
    const action = parse(
      readFileSync(
        join(projectDir, '.github/actions/restore-electron-download-cache/action.yml'),
        'utf8'
      )
    )
    const steps = action.runs.steps
    expect(steps[0].run).toContain('resolve-locked-electron-version.mjs')
    expect(steps[0].run).not.toContain('node_modules')
    expect(steps[1].with.key).toMatch(/^electron-download-v2-/)
  })
})
