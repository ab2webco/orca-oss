import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const projectDir = resolve(import.meta.dirname, '../..')
const hookScript = join(projectDir, '.claude/hooks/board-state-guard.py')
const settingsPath = join(projectDir, '.claude/settings.json')
const tempDirs = []

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

/** A repo on a branch whose name carries the ticket, like the real worktrees. */
function makeRepo(branch) {
  const root = mkdtempSync(join(tmpdir(), 'orca-board-state-guard-'))
  tempDirs.push(root)
  git(root, ['init', '--quiet'])
  git(root, ['config', 'user.email', 'board-state-guard-test@example.com'])
  git(root, ['config', 'user.name', 'Board State Guard Test'])
  git(root, ['checkout', '--quiet', '-b', branch])
  return root
}

function writeStub(bin, name, body) {
  const path = join(bin, name)
  writeFileSync(path, body)
  chmodSync(path, 0o755)
}

/**
 * Stub `orca` and `gh` earlier on PATH than the real ones. `state` null makes
 * the board lookup fail, which is a separate case from a ticket in the wrong
 * column; `prTitle` null makes `gh pr view` fail, as it would offline.
 */
function makeStubBin(state, prTitle) {
  const bin = mkdtempSync(join(tmpdir(), 'orca-board-state-guard-bin-'))
  tempDirs.push(bin)
  writeStub(
    bin,
    'orca',
    state === null
      ? '#!/bin/sh\nexit 1\n'
      : `#!/bin/sh\ncat <<'JSON'\n${JSON.stringify({
          ok: true,
          result: { workItem: { identifier: 'ORCA-155', state: { name: state } } }
        })}\nJSON\n`
  )
  writeStub(
    bin,
    'gh',
    prTitle === null
      ? '#!/bin/sh\nexit 1\n'
      : `#!/bin/sh\nprintf '%s\\n' ${JSON.stringify(prTitle)}\n`
  )
  return bin
}

function runHook({ command, cwd, state = 'In Progress', prTitle = null }) {
  const stubBin = makeStubBin(state, prTitle)
  const result = spawnSync('python3', [hookScript], {
    input: JSON.stringify({ tool_input: { command }, cwd }),
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${stubBin}:${process.env.PATH}`,
      ORCA_CLI_COMMAND: join(stubBin, 'orca')
    },
    timeout: 20_000
  })
  expect(result.error).toBeUndefined()
  expect(result.status, result.stderr).toBe(0)
  return JSON.parse(result.stdout || '{}')
}

function decision(output) {
  return output.hookSpecificOutput?.permissionDecision
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('board-state-guard', () => {
  it('is wired as a PreToolUse Bash hook', () => {
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'))
    const wired = (settings.hooks?.PreToolUse ?? []).some(
      ({ matcher, hooks }) =>
        matcher === 'Bash' &&
        hooks?.some(({ command }) => command.endsWith('/board-state-guard.py'))
    )
    expect(wired).toBe(true)
  })

  it('ignores commands that neither open nor merge a PR', () => {
    const cwd = makeRepo('fabolivark/orca-155-mobile-plane')
    const output = runHook({ command: 'gh pr list --state open', cwd, state: 'Backlog' })
    expect(output).toEqual({})
  })

  it('allows opening a PR when its ticket is In Progress', () => {
    const cwd = makeRepo('fabolivark/orca-155-mobile-plane')
    const output = runHook({ command: 'gh pr create --base main', cwd })
    expect(decision(output)).toBeUndefined()
    expect(output.systemMessage).toContain('ORCA-155')
  })

  // The defect this guard exists for: PRs opened and merged with the ticket
  // still sitting in Backlog, which nothing in the terminal reveals.
  it('refuses to open a PR whose ticket is still in Backlog', () => {
    const cwd = makeRepo('fabolivark/orca-155-mobile-plane')
    const output = runHook({ command: 'gh pr create --base main', cwd, state: 'Backlog' })
    expect(decision(output)).toBe('deny')
    expect(output.hookSpecificOutput.permissionDecisionReason).toContain('status set')
  })

  it('refuses to open a PR whose ticket is only in Todo', () => {
    const cwd = makeRepo('fabolivark/orca-155-mobile-plane')
    const output = runHook({ command: 'gh pr create --base main', cwd, state: 'Todo' })
    expect(decision(output)).toBe('deny')
  })

  it('reads the ticket from the command when the branch does not carry one', () => {
    const cwd = makeRepo('fabolivark/some-branch')
    const output = runHook({
      command: 'gh pr create --title "fix(x): thing (ORCA-155)"',
      cwd,
      state: 'Backlog'
    })
    expect(decision(output)).toBe('deny')
  })

  it('refuses a PR that names no ticket at all', () => {
    const cwd = makeRepo('fabolivark/some-branch')
    const output = runHook({ command: 'gh pr create --title "chore: bump"', cwd })
    expect(decision(output)).toBe('deny')
    expect(output.hookSpecificOutput.permissionDecisionReason).toContain('no-ticket:')
  })

  it('lets an explicit reason stand in for a ticket', () => {
    const cwd = makeRepo('fabolivark/some-branch')
    const output = runHook({
      command: 'gh pr create --title "chore: bump" # no-ticket: version bump for the release',
      cwd
    })
    expect(decision(output)).toBeUndefined()
    expect(output.systemMessage).toContain('version bump for the release')
  })

  // Why this is a deny and not a warning: an unreachable board and a misaligned
  // board produce the same silence, and treating that as consent is how the
  // board fell behind in the first place.
  it('refuses rather than assume when the board cannot be read', () => {
    const cwd = makeRepo('fabolivark/orca-155-mobile-plane')
    const output = runHook({ command: 'gh pr create --base main', cwd, state: null })
    expect(decision(output)).toBe('deny')
    expect(output.hookSpecificOutput.permissionDecisionReason).toContain('board inaccesible')
  })

  it('lets a merge through and says the sweep moves the ticket on a Fixes line', () => {
    const cwd = makeRepo('fabolivark/orca-155-mobile-plane')
    const output = runHook({ command: 'gh pr merge 247 --squash', cwd })
    expect(decision(output)).toBeUndefined()
    expect(output.systemMessage).toContain('Done')
    expect(output.systemMessage).toContain('Fixes ORCA-155')
  })

  // The defect that made the guard deny every merge it was meant to allow: the
  // coordinator merges standing on `main`, so no branch names a ticket and the
  // command carries only a PR number. Every earlier case ran from a
  // ticket-named branch, so the fixture looked exactly like the caller allowed.
  it('resolves the ticket from the PR title when merging from main', () => {
    const cwd = makeRepo('main')
    const output = runHook({
      command: 'gh pr merge 250 --squash --delete-branch',
      cwd,
      prTitle: 'docs(headless): register agent accounts (ORCA-155)'
    })
    expect(decision(output)).toBeUndefined()
    expect(output.systemMessage).toContain('ORCA-155')
    expect(output.systemMessage).toContain('Done')
  })

  it('still refuses a merge whose PR title names no ticket', () => {
    const cwd = makeRepo('main')
    const output = runHook({
      command: 'gh pr merge 250 --squash',
      cwd,
      prTitle: 'chore: unrelated'
    })
    expect(decision(output)).toBe('deny')
  })

  it('does not consult the PR title when opening a PR', () => {
    const cwd = makeRepo('main')
    const output = runHook({
      command: 'gh pr create --title "chore: bump"',
      cwd,
      prTitle: 'anything (ORCA-155)'
    })
    expect(decision(output)).toBe('deny')
  })

  // ORCA-362: el cuerpo de un PR de release LISTA sus tickets. Leido como texto
  // del comando, la guarda atribuia el PR al primero mencionado y exigia moverlo.
  it('ignores tickets named inside a heredoc body', () => {
    const cwd = makeRepo('main')
    const command = [
      "cat > /tmp/body.md <<'BODY'",
      'Entra ORCA-155 y tambien ORCA-347, los dos ya en Done.',
      'BODY',
      'gh pr merge 259 --squash'
    ].join('\n')
    const output = runHook({
      command,
      cwd,
      prTitle: 'chore(release): lab.49 (ORCA-361)'
    })
    expect(decision(output)).toBeUndefined()
    expect(output.systemMessage).toContain('ORCA-361')
  })

  // ORCA-432: the create command quoted inside an `echo` argument. Same bug as
  // ORCA-362 on another surface: data read as the command.
  it('ignores a PR command quoted inside an argument of another command', () => {
    const cwd = makeRepo('fabolivark/orca-155-mobile-plane')
    const output = runHook({
      command: 'echo "then run gh pr create --base main and gh pr merge 5" >> notes.md',
      cwd,
      state: 'Backlog'
    })
    expect(output).toEqual({})
  })

  // ORCA-1023: refused live twice. A `|` or `;` inside quotes was read as a separator, so the
  // quoted text after it looked like a command.
  it.each([
    'rg "a | gh pr create" docs',
    "git log --grep 'x; gh pr create'",
    'orca plane comment add ORCA-155 --body "opened | gh pr merge 5 next"'
  ])('ignores a PR command after a quoted separator: %j', (command) => {
    const cwd = makeRepo('fabolivark/some-branch')
    expect(runHook({ command, cwd, state: 'Backlog' })).toEqual({})
  })

  it('sees `gh pr create` with `-R` before the subcommand', () => {
    const cwd = makeRepo('fabolivark/orca-155-mobile-plane')
    const output = runHook({ command: 'gh pr -R o/r create --base main', cwd, state: 'Backlog' })
    expect(decision(output)).toBe('deny')
  })

  it('still sees a PR command after a separator', () => {
    const cwd = makeRepo('fabolivark/orca-155-mobile-plane')
    for (const command of [
      'git push && gh pr create --base main',
      'git push; gh pr create --base main',
      'git push\n  gh pr create --base main',
      'echo $(gh pr create --base main)',
      'echo `gh pr create --base main`',
      'if gh pr create --base main; then echo ok; fi',
      'for i in 1; do gh pr create --base main; done',
      'true && { gh pr create --base main; }',
      'case $x in y) gh pr create --base main ;; esac',
      'true && ! gh pr create --base main'
    ]) {
      const output = runHook({ command, cwd, state: 'Backlog' })
      expect(decision(output), command).toBe('deny')
    }
  })

  it('says nothing more to move when the merged ticket is already Done', () => {
    const cwd = makeRepo('fabolivark/orca-155-mobile-plane')
    const output = runHook({ command: 'gh pr merge 247 --squash', cwd, state: 'Done' })
    expect(output.systemMessage).toContain('ya está en Done')
  })
})
