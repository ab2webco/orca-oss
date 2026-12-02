import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const repoRoot = resolve(import.meta.dirname, '../..')
const actionPath = join(repoRoot, '.github/actions/pnpm-install/action.yml')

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

function installSteps() {
  const found = []
  for (const path of yamlFiles()) {
    const file = relative(repoRoot, path).split(sep).join('/')
    for (const { job, step } of stepsOf(parse(readFileSync(path, 'utf8')))) {
      const command = String(step.run ?? step.with?.command ?? '')
      if (/\bpnpm (?:--dir "[^"]*" )?install\b/.test(command)) {
        found.push({ where: `${file}#${job}#${step.name ?? command.slice(0, 40)}`, step })
      }
    }
  }
  return found
}

// Why: pnpm 10.24 waits forever on a tarball body that stalls after its headers,
// which used up a 45-minute e2e job on 2026-12-02 (ORCA-1548).
describe('every CI pnpm install has a per-attempt timeout and a retry', () => {
  const installs = installSteps()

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
      expect(step.uses).toMatch(/^nick-fields\/retry@/)
      expect(step.with.timeout_minutes ?? step.with.timeout_seconds).toBeTruthy()
      expect(Number(step.with.max_attempts)).toBeGreaterThanOrEqual(2)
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
