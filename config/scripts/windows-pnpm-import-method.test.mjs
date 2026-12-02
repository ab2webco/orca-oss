import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const repoRoot = resolve(import.meta.dirname, '../..')
const workflowsDir = join(repoRoot, '.github/workflows')
const MATRIX_COPY =
  "--package-import-method=${{ startsWith(matrix.os, 'windows') && 'copy' || 'auto' }}"
const RUNNER_COPY = "--package-import-method=${{ runner.os == 'Windows' && 'copy' || 'auto' }}"

function readYaml(path) {
  return parse(readFileSync(path, 'utf8'))
}

function installCommand(step) {
  if (step.uses === './.github/actions/pnpm-install') {
    return `pnpm install ${step.with?.args ?? '--frozen-lockfile'}`
  }
  const command = String(step.run ?? step.with?.command ?? '')
  return /\bpnpm install\b/.test(command) ? command : null
}

function localActionPath(uses) {
  if (typeof uses !== 'string' || !uses.startsWith('./')) {
    return null
  }
  const dir = join(repoRoot, uses)
  return ['action.yml', 'action.yaml'].map((name) => join(dir, name)).find(existsSync) ?? null
}

// Why: composite actions run their own installs, so follow `uses: ./...` from each Windows job.
function windowsInstalls() {
  const installs = []
  const actionsUsed = new Set()
  for (const file of readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name))) {
    const workflow = readYaml(join(workflowsDir, file))
    for (const [name, job] of Object.entries(workflow?.jobs ?? {})) {
      if (!JSON.stringify([job['runs-on'], job.strategy?.matrix]).includes('windows')) {
        continue
      }
      const matrix = Boolean(job.strategy?.matrix)
      const pending = (job.steps ?? []).map((step) => ({ step, from: `${file}#${name}` }))
      const seen = new Set()
      while (pending.length > 0) {
        const { step, from } = pending.shift()
        const command = installCommand(step)
        if (command) {
          const inAction = from.includes('.github/actions/')
          installs.push([
            from,
            command,
            inAction ? RUNNER_COPY : matrix ? MATRIX_COPY : '--package-import-method=copy'
          ])
        }
        const actionPath = localActionPath(step.uses)
        if (actionPath && !seen.has(actionPath)) {
          seen.add(actionPath)
          actionsUsed.add(step.uses.replace(/\/$/, ''))
          const action = readYaml(actionPath)
          const from = relative(repoRoot, actionPath).split(sep).join('/')
          pending.push(...(action?.runs?.steps ?? []).map((inner) => ({ step: inner, from })))
        }
      }
    }
  }
  return { installs, actionsUsed }
}

// Why: a hard-linked tsc.exe or source file can resolve to the pnpm store and panic tsgo (ORCA-1527).
describe('Windows jobs install pnpm packages as copies', () => {
  const { installs, actionsUsed } = windowsInstalls()

  it('finds the Windows installs in workflows and in the composite actions they use', () => {
    const sources = installs.map(([from]) => from)
    expect(sources).toContain('pr.yml#package_windows')
    expect(sources).toContain('.github/actions/verify-packaged-plugin-seal/action.yml')
  })

  it('no Windows job uses install-node-dependencies, whose script-free install has no copy flag', () => {
    expect(actionsUsed).not.toContain('./.github/actions/install-node-dependencies')
  })

  it.each(installs)(
    '%s passes the copy import method on the command line',
    (_from, command, flag) => {
      expect(command).toContain(flag)
    }
  )
})
