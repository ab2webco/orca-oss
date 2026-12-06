import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

// ORCA-1270: the mod's validate and test ran only in the merge queue, so #1302 broke it on a
// green PR. A push that touches the mod now runs both on Linux; other pushes skip the job.
const workflow = parse(readFileSync('.github/workflows/pr.yml', 'utf8'))
const e2eWorkflow = parse(readFileSync('.github/workflows/e2e.yml', 'utf8'))
const installAction = parse(readFileSync('.github/actions/install-claude-code/action.yml', 'utf8'))

const INSTALL = './.github/actions/install-claude-code'
const MOD_DIR = 'resources/claude-plugins/orca-game'
const scopeStep = workflow.jobs['e2e-paths'].steps.find((step) => step.id === 'orca-game-mod')
const verifyStep = workflow.jobs.verify.steps.find(
  (step) => step.name === 'Require successful checks'
)

// Replays the scope step with `git diff` stubbed to print the given paths.
function modScope(paths, gitExit = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'orca-mod-scope-'))
  try {
    const output = join(dir, 'out')
    const listed = paths.map((p) => `'${p}'`).join(' ')
    writeFileSync(join(dir, 'git'), `#!/bin/sh\nprintf '%s\\n' ${listed}\nexit ${gitExit}\n`)
    chmodSync(join(dir, 'git'), 0o755)
    const result = spawnSync('bash', ['-c', scopeStep.run], {
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        GITHUB_OUTPUT: output,
        BASE_SHA: 'base',
        HEAD_SHA: 'head'
      }
    })
    return {
      status: result.status,
      output: result.status === 0 ? readFileSync(output, 'utf8') : ''
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function verifyExitCode(eventName, overrides) {
  const env = { ...process.env, DRAFT: 'false', EVENT_NAME: eventName }
  for (const job of workflow.jobs.verify.needs) {
    env[job.toUpperCase().replaceAll('-', '_')] = 'success'
  }
  return spawnSync('bash', ['-c', verifyStep.run], { env: { ...env, ...overrides } }).status
}

describe('orca-game mod checks on a PR push', () => {
  const job = workflow.jobs.orca_game_mod

  it('runs on a push whose diff touches the mod, and leaves the queue to verify-windows', () => {
    expect(job.needs).toBe('e2e-paths')
    expect(job.if).toBe(
      "github.event_name == 'pull_request' && needs.e2e-paths.outputs.orca_game_mod == 'true'"
    )
    expect(job['runs-on']).toMatch(/^ubuntu-/)
    expect(workflow.jobs['e2e-paths'].outputs.orca_game_mod).toBe(
      '${{ steps.orca-game-mod.outputs.should_run }}'
    )
    expect(workflow.jobs['verify-windows'].if).toBe("github.event_name == 'merge_group'")
  })

  it('validates and tests the mod with the pinned Claude Code, after the canary', () => {
    for (const steps of [job.steps, workflow.jobs['verify-windows'].steps]) {
      const install = steps.findIndex((step) => step.uses === INSTALL)
      const mod = steps.findIndex((step) => step.name === 'Validate and test the orca-game mod')
      expect(install).toBeGreaterThanOrEqual(0)
      expect(mod).toBeGreaterThan(install)
      expect(steps[mod]['working-directory']).toBe(MOD_DIR)
      expect(steps[mod].run).toContain('claude plugin validate .')
      expect(steps[mod].run).toContain('claude plugin test .')
    }
    const canary = job.steps.findIndex((step) =>
      step.run?.includes('node config/scripts/claude-mod-reexport-canary.mjs')
    )
    const mod = job.steps.findIndex((step) => step.name === 'Validate and test the orca-game mod')
    expect(canary).toBeGreaterThanOrEqual(0)
    expect(canary).toBeLessThan(mod)
  })

  it('pins Claude Code once, in the install action every caller uses', () => {
    const pins = []
    for (const dir of ['.github/workflows', '.github/actions/install-claude-code']) {
      for (const file of readdirSync(dir).filter((f) => /\.ya?ml$/.test(f))) {
        const text = readFileSync(join(dir, file), 'utf8')
        pins.push(...[...text.matchAll(/@anthropic-ai\/claude-code@[^\s'"]+/g)].map((m) => m[0]))
      }
    }
    expect(pins).toEqual([expect.stringMatching(/^@anthropic-ai\/claude-code@\d+\.\d+\.\d+$/)])
    expect(
      installAction.runs.steps.map((step) => step.run ?? step.with?.command).join('\n')
    ).toContain(pins[0])
    for (const steps of [
      job.steps,
      workflow.jobs['verify-windows'].steps,
      e2eWorkflow.jobs.e2e.steps,
      e2eWorkflow.jobs['changed-e2e'].steps
    ]) {
      expect(steps.some((step) => step.uses === INSTALL)).toBe(true)
    }
  })

  // ORCA-1083: on every push, not only a mod push, since the mod specs import app sources.
  it('typechecks the mod on every push in the required typecheck job, declarations first', () => {
    const steps = workflow.jobs.typecheck.steps
    expect(workflow.jobs.typecheck.if).toBeUndefined()
    expect(workflow.jobs.verify.needs).toContain('typecheck')
    const install = steps.findIndex((step) => step.uses === INSTALL)
    const write = steps.findIndex(
      (step) => step.run === 'node config/scripts/write-claude-mod-types.mjs'
    )
    const ratchet = steps.findIndex(
      (step) => step.run === 'pnpm run check:orca-game-mod-typecheck-ratchet'
    )
    expect(install).toBeGreaterThanOrEqual(0)
    expect(write).toBeGreaterThan(install)
    expect(ratchet).toBeGreaterThan(write)
  })

  it('gates the required verify check on the job', () => {
    expect(workflow.jobs.verify.needs).toContain('orca_game_mod')
    expect(verifyStep.env.ORCA_GAME_MOD).toBe('${{ needs.orca_game_mod.result }}')
  })

  describe.skipIf(process.platform === 'win32')('scope and verdict', () => {
    it.each([
      [`${MOD_DIR}/hooks/fleet-sync.ts`, true],
      [`${MOD_DIR}/tests/fleet-sync.test.ts`, true],
      ['.github/actions/install-claude-code/action.yml', true],
      ['.github/workflows/pr.yml', true],
      ['config/scripts/claude-mod-reexport-canary.mjs', true],
      ['resources/claude-plugins/orca-jev-mod-skills/plugin.json', false],
      ['src/main/claude/orchestrator-game-plugin.ts', false],
      ['docs/reference/ci-merge-queue.md', false]
    ])('%s runs the mod job: %s', (path, expected) => {
      expect(modScope(['README.md', path])).toEqual({
        status: 0,
        output: `should_run=${expected}\n`
      })
    })

    it('fails instead of skipping when the diff cannot be read', () => {
      expect(modScope([], 128).status).not.toBe(0)
    })

    it.each([
      ['pull_request', 'success', 0],
      ['pull_request', 'skipped', 0],
      ['pull_request', 'failure', 1],
      ['pull_request', 'cancelled', 1],
      ['merge_group', 'skipped', 0]
    ])('verify on %s with the mod job %s exits %i', (eventName, result, expected) => {
      expect(verifyExitCode(eventName, { ORCA_GAME_MOD: result })).toBe(expected)
    })
  })
})
