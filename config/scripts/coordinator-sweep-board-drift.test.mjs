import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

/**
 * `planeStdout` null makes `orca plane list` fail the way an outage or an
 * exhausted API does; a payload stands in for a board that answered.
 */
function makeStubBin(planeStdout) {
  const bin = mkdtempSync(join(tmpdir(), 'orca-sweep-bin-'))
  tempDirs.push(bin)
  writeStub(
    bin,
    'orca',
    planeStdout === null ? '#!/bin/sh\nexit 1\n' : `#!/bin/sh\ncat <<'JSON'\n${planeStdout}\nJSON\n`
  )
  // Why gh returns nothing: the merged-PR half is not what these cases measure.
  writeStub(bin, 'gh', '#!/bin/sh\nexit 0\n')
  writeStub(bin, 'git', '#!/bin/sh\nexit 0\n')
  return bin
}

function sweepLine(planeStdout) {
  const stubBin = makeStubBin(planeStdout)
  const result = spawnSync('bash', [sweepScript, '--tick'], {
    encoding: 'utf8',
    cwd: projectDir,
    env: {
      ...process.env,
      PATH: `${stubBin}:${process.env.PATH}`,
      ORCA_CLI_COMMAND: join(stubBin, 'orca')
    }
  })
  // Why `--tick`: bare invocation is the Monitor's endless loop and never returns.
  const line = (result.stdout || '').split('\n').find((l) => l.startsWith('SWEEP'))
  expect(line, result.stderr).toBeTruthy()
  return line
}

function drift(line) {
  return line.match(/board-drift:(\S+)/)?.[1]
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('coordinator-sweep board-drift', () => {
  // The defect: a healthy board with nothing in progress read as "no sé",
  // which trains everyone to ignore the counter that exists to be read.
  it('reports none when the board answered with nothing in progress', () => {
    expect(drift(sweepLine('{"ok":true,"result":[]}'))).toBe('none')
  })

  it('reports ? when the board could not be read at all', () => {
    expect(drift(sweepLine(null))).toBe('?')
  })

  it('reports ? when the board answered but refused the query', () => {
    expect(drift(sweepLine('{"ok":false,"error":{"code":"invalid_argument"}}'))).toBe('?')
  })
})

/**
 * A board with ORCA-99 In Progress and a gh whose merged list holds `body`'s PR #12. The fake `orca`
 * records each call, so the test sees whether the sweep itself moved the ticket.
 */
function sweepAfterMerge(body) {
  const bin = mkdtempSync(join(tmpdir(), 'orca-sweep-bin-'))
  tempDirs.push(bin)
  const merged = JSON.stringify([
    {
      number: 12,
      title: 'fix: algo (ORCA-99) (#12)',
      body,
      mergedAt: '2026-12-06T19:00:00Z',
      mergeCommit: { oid: '34eaee350c0123456789' }
    }
  ])
  writeStub(
    bin,
    'gh',
    `#!/bin/sh\ncase "$*" in *"--state merged --limit"*) cat <<'JSON'\n${merged}\nJSON\n;; *) echo '[]' ;; esac\n`
  )
  writeStub(bin, 'git', '#!/bin/sh\nexit 0\n')
  const issue = JSON.stringify({
    ok: true,
    result: {
      workItem: {
        state: { name: 'In Progress', group: 'started' },
        updatedAt: '2026-12-06T10:00:00Z'
      },
      comments: []
    }
  })
  writeStub(
    bin,
    'orca',
    `#!/bin/sh\necho "$*" >> ${bin}/calls\ncase "$*" in\n` +
      `  "plane list"*) echo '{"ok":true,"result":[{"identifier":"ORCA-99"}]}' ;;\n` +
      `  "plane issue"*) echo '${issue}' ;;\n` +
      `  "terminal list"*) echo '{"ok":true,"result":{"terminals":[]}}' ;;\n` +
      `  *) echo '{"ok":true}' ;;\nesac\n`
  )
  const result = spawnSync('bash', [sweepScript, '--tick'], {
    encoding: 'utf8',
    cwd: projectDir,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      ORCA_CLI_COMMAND: join(bin, 'orca')
    }
  })
  const line = (result.stdout || '').split('\n').find((l) => l.startsWith('SWEEP'))
  expect(line, result.stderr).toBeTruthy()
  const calls = existsSync(join(bin, 'calls')) ? readFileSync(join(bin, 'calls'), 'utf8') : ''
  return { line, calls }
}

describe('coordinator-sweep closing a merged ticket', () => {
  // The defect (ORCA-1020): `gh pr merge --auto` only queues, so no hook saw the merge land and
  // the ticket stayed In Progress until someone moved it by hand.
  it('moves to Done the ticket a merged PR says it fixes, and says so on the line', () => {
    const { line, calls } = sweepAfterMerge('## Linked Issue\n\nFixes ORCA-99\n')

    expect(calls).toMatch(/plane status set --id ORCA-99 .*--to Done/)
    expect(calls).toMatch(/plane comment add --id ORCA-99 .*#12 merged as 34eaee350c/)
    expect(line).toContain('board-closed:ORCA-99(#12)')
    expect(drift(line)).toBe('none')
  })

  // Seen live: 60 real PR bodies weigh about 277 KB, past Linux's 128 KB cap on one argument, so
  // passing them to jq with --argjson failed and the line read `board-closed:?`.
  it('still closes when the merged PR bodies pass 128 KB', () => {
    const { line, calls } = sweepAfterMerge(`Fixes ORCA-99\n\n${'padding '.repeat(25_000)}\n`)

    expect(calls).toMatch(/plane status set --id ORCA-99 .*--to Done/)
    expect(line).toContain('board-closed:ORCA-99(#12)')
  })

  it('names but never closes a ticket the PR is only part of', () => {
    const { line, calls } = sweepAfterMerge('## Linked Issue\n\nPart of ORCA-99\n')

    expect(calls).not.toContain('status set')
    expect(line).toContain('board-closed:none')
    expect(drift(line)).toBe('ORCA-99(no-fixes-line)')
  })
})
