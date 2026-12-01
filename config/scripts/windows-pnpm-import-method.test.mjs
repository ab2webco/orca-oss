import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const workflowsDir = resolve(import.meta.dirname, '../../.github/workflows')
const MATRIX_COPY =
  "--package-import-method=${{ startsWith(matrix.os, 'windows') && 'copy' || 'auto' }}"

function windowsInstallSteps() {
  const steps = []
  for (const file of readdirSync(workflowsDir).filter((name) => /\.ya?ml$/.test(name))) {
    const workflow = parse(readFileSync(join(workflowsDir, file), 'utf8'))
    for (const [name, job] of Object.entries(workflow?.jobs ?? {})) {
      if (!JSON.stringify([job['runs-on'], job.strategy?.matrix]).includes('windows')) {
        continue
      }
      for (const step of job.steps ?? []) {
        const command = String(step.run ?? step.with?.command ?? '')
        if (/\bpnpm install\b/.test(command)) {
          steps.push([`${file}#${name}`, command, Boolean(job.strategy?.matrix)])
        }
      }
    }
  }
  return steps
}

// Why: a hard-linked tsc.exe or source file can resolve to the pnpm store and panic tsgo (ORCA-1527).
describe('Windows jobs install pnpm packages as copies', () => {
  const steps = windowsInstallSteps()

  it('finds the Windows install steps', () => {
    expect(steps.map(([id]) => id)).toContain('pr.yml#package_windows')
  })

  it.each(steps)('%s passes the copy import method on the command line', (_id, command, matrix) => {
    expect(command).toContain(matrix ? MATRIX_COPY : '--package-import-method=copy')
  })
})
