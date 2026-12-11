import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const projectDir = resolve(import.meta.dirname, '../..')
const sweepScript = join(projectDir, '.claude/hooks/coordinator-sweep.sh')
const tempDirs = []

function writeStub(bin, name, body) {
  const path = join(bin, name)
  writeFileSync(path, body)
  chmodSync(path, 0o755)
}

const remoteRows = JSON.stringify({
  ok: true,
  result: {
    worktrees: [
      { path: '/i/orca', branch: 'refs/heads/main', isMainWorktree: true },
      { path: '/i/ws/orca-1657', branch: 'refs/heads/fabolivark/orca-1657', isMainWorktree: false },
      { path: '/i/ws/orca-1700', branch: 'refs/heads/fabolivark/orca-1700', isMainWorktree: false },
      { path: '/i/ws/orca-1701', branch: 'refs/heads/fabolivark/orca-1701', isMainWorktree: false }
    ]
  }
})

/**
 * No local member worktree; on paired host imac, orca-1657's PR merged, orca-1700's is open and
 * orca-1701 has none. `m1Answers` false makes the m1 host fail its worktree read.
 */
function sweepLine({ m1Answers = true } = {}) {
  const bin = mkdtempSync(join(tmpdir(), 'orca-sweep-remote-'))
  tempDirs.push(bin)
  writeStub(
    bin,
    'git',
    `#!/bin/sh
case "$1" in
  worktree) printf 'worktree /wt/main\\nbranch refs/heads/main\\n' ;;
esac
`
  )
  writeStub(
    bin,
    'gh',
    `#!/bin/sh
case "$*" in
  *"--head fabolivark/orca-1657 --state merged"*) echo 6 ;;
  *"--head fabolivark/orca-1700 --state open"*) echo 7 ;;
esac
`
  )
  writeStub(
    bin,
    'orca',
    `#!/bin/sh
case "$*" in
  "environment list --json") echo '{"ok":true,"result":{"environments":[{"name":"imac"},{"name":"m1"}]}}' ;;
  *"worktree list --environment imac"*) echo '${remoteRows}' ;;
  *"worktree list --environment m1"*) ${m1Answers ? `echo '{"ok":true,"result":{"worktrees":[]}}'` : `echo '{"ok":false,"error":{"code":"unreachable"}}'; exit 1`} ;;
  terminal*) echo '{"result":{"terminals":[]}}' ;;
  *) echo '{"ok":true}' ;;
esac
`
  )
  const result = spawnSync('bash', [sweepScript, '--tick'], {
    encoding: 'utf8',
    cwd: projectDir,
    env: {
      ...process.env,
      ORCA_CLI_COMMAND: join(bin, 'orca'),
      PATH: `${bin}:${process.env.PATH}`,
      ORCA_SWEEP_ROOT: projectDir
    }
  })
  const line = (result.stdout || '').split('\n').find((l) => l.startsWith('SWEEP'))
  expect(line, result.stderr).toBeTruthy()
  return line
}

const leftover = (line) => line.match(/leftover-worktrees:([^|]*)\|/)[1].trim()

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('coordinator-sweep leftover worktrees on paired hosts (ORCA-1658)', () => {
  // The defect: five merged member worktrees piled up on imac while the sweep said none.
  it("names a paired host's merged member worktree and skips the ones still in flight", () => {
    expect(leftover(sweepLine())).toBe('imac:orca-1657')
  })

  // Why: a host whose list was not read must not read as a host with nothing left behind.
  it('marks a paired host it could not read with ?', () => {
    expect(leftover(sweepLine({ m1Answers: false }))).toBe('imac:orca-1657 m1:?')
  })
})
