import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSequencedSetupAgentCommands } from './setup-agent-sequencing'
import { buildSetupRunnerCommand } from './setup-runner-command'

// Why: the launch string is typed into whatever interactive shell the pane runs, so each
// installed shell types it here exactly as a Setup tab would.
const TYPING_SHELLS = ['bash', 'zsh', 'sh'].filter(
  (shell) => spawnSync(shell, ['-c', 'exit 0']).status === 0
)

function typeInto(shell: string, command: string) {
  return spawnSync(shell, ['-c', command], { encoding: 'utf-8' })
}

describe.skipIf(process.platform === 'win32')('setup runner launch with a missing runner', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "orca runner's dir-"))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it.each(TYPING_SHELLS)('names the missing path and exits 127 when typed into %s', (shell) => {
    const runnerPath = join(dir, 'setup-runner.sh')
    const result = typeInto(shell, buildSetupRunnerCommand(runnerPath, 'posix'))

    expect(result.status).toBe(127)
    expect(result.stderr).toContain(`Orca: runner script not found: ${runnerPath}`)
  })

  it.each(TYPING_SHELLS)('still runs a present runner and keeps its exit code in %s', (shell) => {
    const runnerPath = join(dir, 'setup-runner.sh')
    writeFileSync(runnerPath, '#!/usr/bin/env bash\necho "runner ran in $PWD"\nexit 3\n')
    const result = spawnSync(shell, ['-c', buildSetupRunnerCommand(runnerPath, 'posix')], {
      cwd: dir,
      encoding: 'utf-8'
    })

    expect(result.status).toBe(3)
    // Why: macOS tmpdir is under the /var -> /private/var symlink and the shell reports the real cwd.
    expect(result.stdout).toBe(`runner ran in ${realpathSync(dir)}\n`)
    expect(result.stderr).toBe('')
  })

  it('reports the missing runner through the setup gate, whose marker records 127', () => {
    const runnerPath = join(dir, 'setup-runner.sh')
    const { setupCommand } = createSequencedSetupAgentCommands({
      runnerScriptPath: runnerPath,
      startupCommand: 'claude',
      platform: 'posix',
      nonce: 'n1'
    })
    const result = typeInto('bash', setupCommand)
    const markerPath = `${runnerPath}.n1.done`

    expect(result.status).toBe(127)
    expect(result.stderr).toContain(`Orca: runner script not found: ${runnerPath}`)
    expect(existsSync(markerPath)).toBe(true)
    expect(readFileSync(markerPath, 'utf-8')).toBe('n1:127\n')
  })
})
