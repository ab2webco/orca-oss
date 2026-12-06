import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const repoRoot = resolve(__dirname, '..', '..')
const thisFile = 'config/scripts/vitest-orca-cli-seal.test.ts'
// Inlined: importing the setup module would itself seal the env and hide a missing setup entry.
const trapDir = resolve(__dirname, 'orca-cli-trap')
const UNSEALED_SUITE_FLAG = 'ORCA_CLI_SEAL_RUN_UNSEALED_SUITE'
const tempDirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'orca-cli-seal-'))
  tempDirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

/** A stand-in for the pane's real CLI: it records every call, as the real board would. */
function realCli(dir: string, name: string, log: string): string {
  const cli = join(dir, name)
  writeFileSync(cli, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n`)
  chmodSync(cli, 0o755)
  return cli
}

// The suite a future author writes and forgets to seal: it runs a hook with the inherited env.
describe.runIf(process.env[UNSEALED_SUITE_FLAG] === '1')('an unsealed hook suite', () => {
  it('runs a hook that calls the Orca CLI without stubbing it', () => {
    spawnSync(
      'bash',
      ['-c', `source '${join(repoRoot, '.claude/hooks/orca-cli.sh')}'; orca plane comment ORCA-99`],
      { env: { ...process.env }, encoding: 'utf8' }
    )
  })
})

describe.skipIf(process.env[UNSEALED_SUITE_FLAG] === '1')('vitest orca cli seal', () => {
  it('hides the pane CLI and puts the trap first on PATH', () => {
    expect(process.env.ORCA_GAME_CLI).toBeUndefined()
    expect(process.env.ORCA_CLI_COMMAND).toBeUndefined()
    const path = (process.env.PATH ?? '').split(delimiter)
    expect(path[0]).toBe(trapDir)
    expect(path.filter((dir) => dir.endsWith('linux-orca-cli-shim'))).toEqual([])
  })

  it.runIf(process.platform !== 'win32')(
    'resolves the hooks CLI to the trap when a suite stubs nothing',
    () => {
      const run = spawnSync('python3', [join(repoRoot, '.claude/hooks/orca_cli.py')], {
        env: { ...process.env },
        encoding: 'utf8'
      })
      expect(run.stdout.trim()).toBe(join(trapDir, 'orca-ide'))
    }
  )

  it.runIf(process.platform !== 'win32')(
    'fails a suite that reaches the CLI unstubbed, and the pane CLI is never run',
    () => {
      const dir = tempDir()
      const realLog = join(dir, 'real-cli.log')
      const shimDir = join(dir, 'linux-orca-cli-shim')
      mkdirSync(shimDir)
      realCli(shimDir, 'orca', realLog)
      const paneEnv = {
        ...process.env,
        ORCA_GAME_CLI: realCli(dir, 'orca-ide', realLog),
        PATH: [
          shimDir,
          ...(process.env.PATH ?? '').split(delimiter).filter((d) => d !== trapDir)
        ].join(delimiter),
        [UNSEALED_SUITE_FLAG]: '1'
      }
      delete paneEnv.ORCA_CLI_TRAP_LOG

      const run = spawnSync(
        process.execPath,
        [
          join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs'),
          'run',
          '--config',
          'config/vitest.config.ts',
          thisFile
        ],
        { cwd: repoRoot, env: paneEnv, encoding: 'utf8', timeout: 120_000 }
      )

      const output = `${run.stdout}\n${run.stderr}`
      expect(readFileSync(realLog, { encoding: 'utf8', flag: 'a+' })).toBe('')
      expect(output).toContain('A test ran the Orca CLI without stubbing it')
      expect(output).toContain('orca-ide plane comment ORCA-99')
      expect(run.status, output).toBe(1)
    },
    150_000
  )
})
