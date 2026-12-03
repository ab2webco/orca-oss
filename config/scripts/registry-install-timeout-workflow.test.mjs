import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const repoRoot = resolve(import.meta.dirname, '../..')
const actionPath = join(repoRoot, '.github/actions/pnpm-install/action.yml')
const pnpmInstall = /\bpnpm (?:--dir "[^"]*" )?install\b/
const npmInstall = /\bnpm (?:install|i|ci)\b/

function yamlFiles() {
  const workflowsDir = join(repoRoot, '.github/workflows')
  const actionsDir = join(repoRoot, '.github/actions')
  return [
    ...readdirSync(workflowsDir)
      .filter((name) => /\.ya?ml$/.test(name))
      .map((name) => join(workflowsDir, name)),
    ...readdirSync(actionsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((entry) =>
        ['action.yml', 'action.yaml']
          .map((name) => join(actionsDir, entry.name, name))
          .filter(existsSync)
      )
  ]
}

function stepsOf(doc) {
  return [
    ...Object.entries(doc?.jobs ?? {}).flatMap(([job, body]) =>
      (body.steps ?? []).map((step) => ({ job, step }))
    ),
    ...(doc?.runs?.steps ?? []).map((step) => ({ job: 'composite', step }))
  ]
}

function installSteps(pattern) {
  const found = []
  for (const path of yamlFiles()) {
    const file = relative(repoRoot, path).split(sep).join('/')
    for (const { job, step } of stepsOf(parse(readFileSync(path, 'utf8')))) {
      const command = String(step.run ?? step.with?.command ?? '')
      if (pattern.test(command)) {
        found.push({ where: `${file}#${job}#${step.name ?? command.slice(0, 40)}`, step })
      }
    }
  }
  return found
}

function expectTimeoutAndRetry(step) {
  expect(step.uses).toMatch(/^nick-fields\/retry@/)
  expect(step.with.timeout_minutes ?? step.with.timeout_seconds).toBeTruthy()
  expect(Number(step.with.max_attempts)).toBeGreaterThanOrEqual(2)
}

// Why: pnpm 10.24 waits forever on a tarball body that stalls after its headers,
// which used up a 45-minute e2e job on 2026-12-02 (ORCA-1548).
describe('every CI pnpm install has a per-attempt timeout and a retry', () => {
  const installs = installSteps(pnpmInstall)

  it('finds the installs, including the shared action', () => {
    expect(installs.map(({ where }) => where)).toContain(
      '.github/actions/pnpm-install/action.yml#composite#pnpm install (timeout and one retry)'
    )
    expect(installs.length).toBeGreaterThan(5)
  })

  it.each(installs.map(({ where, step }) => [where, step]))(
    '%s runs under a timeout and retries',
    (_where, step) => {
      expect(step.run, 'use ./.github/actions/pnpm-install instead of a bare run').toBeUndefined()
      expectTimeoutAndRetry(step)
    }
  )

  it('the shared action keeps the lockfile frozen and bounds each attempt per OS', () => {
    const action = parse(readFileSync(actionPath, 'utf8'))
    expect(action.inputs.args.default).toBe('--frozen-lockfile')
    const [retry] = action.runs.steps
    expect(retry.with.max_attempts).toBe(2)
    expect(retry.with.timeout_minutes).toBe(
      "${{ inputs.timeout-minutes || (runner.os == 'Linux' && '5' || '8') }}"
    )
    expect(retry.with.command).toBe(
      'pnpm --dir "${{ inputs.working-directory }}" install ${{ inputs.args }}'
    )
  })
})

// Why: npm sat 5 and 8 minutes on one stalled registry.npmjs.org connection before EIDLETIMEOUT
// and ECONNRESET, failing two e2e shards of one merge group on 2026-12-03 (ORCA-1558).
describe('every CI npm install has a per-attempt timeout and a retry', () => {
  const installs = installSteps(npmInstall)

  it('finds the global installs of node-gyp and Claude Code', () => {
    const where = installs.map(({ where }) => where).join('\n')
    expect(where).toContain('.github/actions/use-external-node-gyp/action.yml#composite#')
    expect(where).toContain('.github/actions/install-claude-code/action.yml#composite#')
  })

  it.each(installs.map(({ where, step }) => [where, step]))(
    '%s runs under a timeout and retries',
    (_where, step) => {
      expect(step.run, 'wrap the install in nick-fields/retry').toBeUndefined()
      expectTimeoutAndRetry(step)
      // Why: nick-fields/retry runs `bash` from PATH, which can be WSL's on a Windows runner.
      expect(step.with.shell).toBe("${{ runner.os == 'Windows' && 'pwsh' || 'bash' }}")
    }
  )
})

function allSteps() {
  return yamlFiles().flatMap((path) => {
    const file = relative(repoRoot, path).split(sep).join('/')
    const doc = parse(readFileSync(path, 'utf8'))
    return [
      ...Object.entries(doc?.jobs ?? {}).flatMap(([job, body]) =>
        (body.steps ?? []).map((step, index, steps) => ({ file, job, body, step, steps, index }))
      ),
      ...(doc?.runs?.steps ?? []).map((step, index, steps) => ({
        file,
        job: 'composite',
        body: {},
        step,
        steps,
        index
      }))
    ]
  })
}

const where = ({ file, job, step }) => `${file}#${job}#${step.name ?? step.uses ?? step.run}`

// Why: pnpm/action-setup runs `npm ci` and `pnpm self-update` with no timeout, input or retry,
// the same unbounded registry fetches as ORCA-1548 and ORCA-1558 (ORCA-1560).
describe('every CI pnpm setup has a per-attempt timeout and a retry', () => {
  const steps = allSteps()

  it('no step uses pnpm/action-setup', () => {
    const direct = steps.filter(({ step }) => (step.uses ?? '').startsWith('pnpm/action-setup@'))
    expect(direct.map(where), 'use ./.github/actions/setup-pnpm').toEqual([])
  })

  it('the shared action installs the packageManager pnpm under a timeout and retry', () => {
    const action = parse(
      readFileSync(join(repoRoot, '.github/actions/setup-pnpm/action.yml'), 'utf8')
    )
    const install = action.runs.steps.find((step) =>
      (step.uses ?? '').startsWith('nick-fields/retry@')
    )
    expectTimeoutAndRetry(install)
    expect(install.with.command).toMatch(
      /^npm install --prefix .* pnpm@\$\{\{ steps\.version\.outputs\.version \}\}$/
    )
    expect(
      steps.filter(({ step }) => step.uses === './.github/actions/setup-pnpm').length
    ).toBeGreaterThan(30)
  })
})

function engineNode() {
  return JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).engines.node
}

function requestedNodeVersions({ body, step }) {
  const requested =
    step.with?.['node-version-file'] === 'package.json' ? engineNode() : step.with?.['node-version']
  const matrixKey = /^\$\{\{ matrix\.(\w+) \}\}$/.exec(String(requested ?? ''))?.[1]
  return matrixKey ? body.strategy.matrix[matrixKey].map(String) : [String(requested ?? '')]
}

function retriedSetupNode({ step, steps, index }) {
  const retry = steps[index + 1]
  return (
    step.id &&
    step['continue-on-error'] === true &&
    step['timeout-minutes'] > 0 &&
    retry?.uses === step.uses &&
    retry.if === `steps.${step.id}.outcome == 'failure'` &&
    retry['timeout-minutes'] > 0 &&
    JSON.stringify(retry.with) === JSON.stringify(step.with)
  )
}

// Why: setup-node finds engines.node in the runner image's tool cache ("Found in cache" on Ubuntu,
// macOS and Windows runners), but downloads any other major with no stall timeout (ORCA-1560).
describe('every CI Node setup that downloads has a per-attempt timeout and a retry', () => {
  const steps = allSteps()
  const setups = steps.filter(({ step }) => (step.uses ?? '').startsWith('actions/setup-node@'))
  const callers = steps.filter(
    ({ step }) => step.uses === './.github/actions/install-node-dependencies'
  )

  it('the repo Node is a bare major the runner images cache', () => {
    expect(engineNode()).toMatch(/^\d+$/)
  })

  it.each(setups.map((entry) => [where(entry), entry]))('%s', (_where, entry) => {
    expect(entry.step.with?.['check-latest'], 'check-latest always downloads').not.toBe(true)
    if (entry.step.with?.['node-version'] === '${{ inputs.node-version }}') {
      return
    }
    const downloads = requestedNodeVersions(entry).some((version) => version !== engineNode())
    if (downloads && !(entry.step.name ?? '').endsWith('(retry)')) {
      expect(retriedSetupNode(entry), 'add timeout-minutes and a retry step').toBeTruthy()
    }
  })

  it.each(callers.map((entry) => [where(entry), entry]))(
    '%s requests the cached Node',
    (_where, entry) => {
      if (entry.step.with?.['node-version']) {
        expect(requestedNodeVersions(entry)).toEqual([engineNode()])
      }
    }
  )
})

function dependencyNames() {
  return new Set(
    ['package.json', 'mobile/package.json', 'site/package.json'].flatMap((file) => {
      const manifest = JSON.parse(readFileSync(join(repoRoot, file), 'utf8'))
      return Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })
    })
  )
}

// Why: npx of a package the repo does not depend on fetches it from the npm registry (ORCA-1560).
describe('every CI npx fetch has a per-attempt timeout and a retry', () => {
  const deps = dependencyNames()
  const fetches = allSteps().flatMap((entry) => {
    const command = String(entry.step.run ?? entry.step.with?.command ?? '')
    const packages = [...command.matchAll(/\bnpx (?:--?\S+ )*([@\w][\w./@-]*)/g)].map(
      (match) => match[1]
    )
    return packages.some((name) => !deps.has(name)) ? [entry] : []
  })

  it('finds the npx pod-install of the iOS release', () => {
    expect(fetches.map(where)).toContain(
      '.github/workflows/mobile-ios-release.yml#ios-build#Install CocoaPods (timeout and retry)'
    )
  })

  it.each(fetches.map((entry) => [where(entry), entry]))(
    '%s runs under a timeout and retries',
    (_where, entry) => {
      expect(entry.step.run, 'wrap the npx fetch in nick-fields/retry').toBeUndefined()
      expectTimeoutAndRetry(entry.step)
    }
  )
})
