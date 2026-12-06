import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const projectDir = resolve(import.meta.dirname, '../..')
const hookScript = join(projectDir, '.claude/hooks/main-merge-guard.py')
const settingsPath = join(projectDir, '.claude/settings.json')
const workingProcessPath = join(projectDir, 'docs/reference/working-process.md')
const tempDirs = []

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

function hasConfiguredMainMergeGuard(settings) {
  return (settings.hooks?.PreToolUse ?? []).some(
    ({ matcher, hooks }) =>
      matcher === 'Bash' && hooks?.some(({ command }) => command.endsWith('/main-merge-guard.py'))
  )
}

function makeRepo(origin = 'git@example.com:owner/repo.git') {
  const root = mkdtempSync(join(tmpdir(), 'orca-main-merge-guard-'))
  tempDirs.push(root)
  // Why: `git init --initial-branch` es de git 2.28 y el piso del repo es 2.25.
  git(root, ['init', '--quiet'])
  git(root, ['config', 'user.email', 'main-merge-guard-test@example.com'])
  git(root, ['config', 'user.name', 'Main Merge Guard Test'])
  git(root, ['checkout', '--quiet', '-b', 'main'])
  git(root, ['remote', 'add', 'origin', origin])
  git(root, ['remote', 'add', 'upstream', 'git@example.com:someone-else/repo.git'])
  writeFileSync(join(root, 'base.txt'), 'base\n')
  git(root, ['add', '-A'])
  git(root, ['commit', '--quiet', '-m', 'base'])
  git(root, ['branch', 'feature'])
  return root
}

// Why: `gh pr merge` resolve la base con una llamada de red. El guard se prueba
// contra un `gh` falso en el PATH para fijar la base sin depender de GitHub.
// `requiredChecks` es lo que contesta la ruleset de main; undefined = la consulta falla.
function makeFakeGhBin(baseRefName, requiredChecks) {
  const bin = mkdtempSync(join(tmpdir(), 'orca-main-merge-guard-bin-'))
  tempDirs.push(bin)
  const script = join(bin, 'gh')
  const base = baseRefName === null ? 'exit 1' : `echo "${baseRefName}"`
  const rules =
    requiredChecks === undefined
      ? 'exit 1'
      : `printf '%s\\n' ${requiredChecks.map((c) => `"${c}"`).join(' ')}`
  const body = `#!/bin/sh\ncase "$*" in *baseRefName*) ${base};; *rules/branches/main*) ${rules};; *) exit 1;; esac\n`
  writeFileSync(script, body)
  chmodSync(script, 0o755)
  return bin
}

function runGuard(command, { cwd, ghBase, requiredChecks, workspacePath } = {}) {
  const repo = cwd ?? makeRepo()
  const env = { ...process.env }
  delete env.ORCA_WORKTREE_ID
  if (workspacePath !== undefined) {
    env.ORCA_WORKTREE_ID = `repo-id::${workspacePath}`
  }
  if (ghBase !== undefined) {
    env.PATH = `${makeFakeGhBin(ghBase, requiredChecks)}:${env.PATH}`
  }
  const result = spawnSync('python3', [hookScript], {
    cwd: repo,
    env,
    encoding: 'utf8',
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: repo }),
    timeout: 20_000
  })
  expect(result.error).toBeUndefined()
  expect(result.status, result.stderr).toBe(0)
  const stdout = result.stdout.trim()
  if (!stdout) {
    return { denied: false, reason: '' }
  }
  const payload = JSON.parse(stdout)
  const decision = payload.hookSpecificOutput?.permissionDecision
  return {
    denied: decision === 'deny',
    reason: payload.hookSpecificOutput?.permissionDecisionReason ?? ''
  }
}

// ORCA-362: el cuerpo de un heredoc es un dato, no el comando. Escribir un
// documento cuyo texto dice "push notifications" activaba la guarda, y los
// apostrofos de la prosa hacian fallar el parseo, que falla cerrado.
describe('main-merge-guard heredoc bodies', () => {
  it('ignores a document whose text mentions push', () => {
    const command = [
      "cat > /tmp/policy.md <<'DOC'",
      "No push notifications. It cannot read your work; we don't collect it.",
      'DOC',
      'echo done'
    ].join('\n')
    expect(runGuard(command).denied).toBe(false)
  })

  it('still refuses a real push to the protected branch', () => {
    expect(runGuard('git push origin main').denied).toBe(true)
  })

  it('still refuses when a real merge command cannot be parsed', () => {
    expect(runGuard('git push origin "main').denied).toBe(true)
  })
})

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('main merge guard static contract', () => {
  it('pins the update floor without claiming it blocks old installations at startup', () => {
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'))
    const workingProcess = readFileSync(workingProcessPath, 'utf8')

    expect(settings.minimumVersion).toBe('2.1.229')
    expect(workingProcess).toContain('piso de actualizaciones, no un requisito de arranque')
    expect(workingProcess).toMatch(/sesión nueva|reinici/i)
  })

  it('detects an absent PreToolUse registration', () => {
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'))

    expect(hasConfiguredMainMergeGuard(settings)).toBe(true)
    delete settings.hooks.PreToolUse
    expect(hasConfiguredMainMergeGuard(settings)).toBe(false)
  })
})

// ORCA-1023: the primary workspace used to exit early, against working-process.md step 7, which
// puts the guarantee on the server because lead and workers share one gh identity.
describe('main merge guard session workspace', () => {
  it.each([
    ['native', (path) => path],
    ['folder workspace', (path) => `${path}::workspace:123e4567-e89b-12d3-a456-426614174000`],
    ['WSL UNC', (path) => `\\\\wsl.localhost\\Ubuntu${path.replaceAll('/', '\\')}`]
  ])(
    'refuses a push to main from the primary worktree with a %s identity',
    (_kind, identityPath) => {
      const repo = makeRepo('git@github.com:ab2webco/orca-oss.git')
      const nested = join(repo, 'nested')
      mkdirSync(nested)

      const result = runGuard('git push origin main', {
        cwd: nested,
        workspacePath: identityPath(repo)
      })
      expect(result.denied).toBe(true)
    }
  )
})

// Why: el `gh` falso es un script `#!/bin/sh` y el PATH se arma con `:`.
describe.skipIf(process.platform === 'win32')('main merge guard', () => {
  describe('refuses merges that land on main', () => {
    it('refuses `gh pr merge` on a PR based on main', () => {
      expect(runGuard('gh pr merge 73 --squash --delete-branch', { ghBase: 'main' }).denied).toBe(
        true
      )
    })

    it('refuses `gh pr merge` with no selector when the current PR targets main', () => {
      expect(runGuard('gh pr merge --admin', { ghBase: 'main' }).denied).toBe(true)
    })

    it('refuses when the base cannot be resolved, instead of assuming it is safe', () => {
      const { denied, reason } = runGuard('gh pr merge 73', { ghBase: null })
      expect(denied).toBe(true)
      expect(reason).toContain('No se pudo resolver la rama base')
    })

    it.each([
      ['git push origin main', 'explicit branch'],
      ['git push origin HEAD:main', 'HEAD refspec'],
      ['git push --force origin feature:refs/heads/main', 'fully qualified destination'],
      ['git push origin +feature:main', 'force refspec'],
      ['git push -o ci.skip origin main', 'push option consuming its value'],
      ['git push --mirror origin', 'mirror'],
      ['git push --all origin', 'all branches'],
      ['git -C . push origin main', 'global option before the subcommand'],
      ['gh api -X PATCH repos/ab2webco/orca-oss/git/refs/heads/main -f sha=deadbeef', 'ref write']
    ])('refuses `%s` (%s)', (command) => {
      expect(runGuard(command).denied).toBe(true)
    })

    it.each(['git push', 'git push origin HEAD', 'git push origin @'])(
      'refuses `%s` while standing on main, where the target is implicit',
      (command) => {
        const repo = makeRepo()
        git(repo, ['checkout', '--quiet', 'main'])
        expect(runGuard(command, { cwd: repo }).denied).toBe(true)
      }
    )

    it.each([
      'gh api -X PUT repos/ab2webco/orca-oss/pulls/73/merge',
      'gh api --method PUT repos/ab2webco/orca-oss/pulls/73/merge -f merge_method=squash',
      'gh api repos/ab2webco/orca-oss/merges -f base=main -f head=feature',
      `gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }'`
    ])('refuses the REST/GraphQL route: %s', (command) => {
      expect(runGuard(command).denied).toBe(true)
    })

    it('refuses a merge hidden after another command in the same call', () => {
      expect(runGuard('npm test && gh pr merge 73', { ghBase: 'main' }).denied).toBe(true)
    })

    // ORCA-1023: each of these ran the merge unchecked; the guard split on spaces only and read
    // `pr merge` only right after `gh`.
    it.each([
      ['gh pr -R ab2webco/orca-oss merge 73 --admin', '`-R` before `merge`'],
      ['gh -R ab2webco/orca-oss pr merge 73 --admin', '`-R` before `pr`'],
      ['cd sub\ngh pr merge 73 --admin', 'a newline'],
      ['true&&gh pr merge 73 --admin', '`&&` with no spaces'],
      ['if true; then gh pr merge 73 --admin; fi', '`then`'],
      ["bash -c 'gh pr merge 73 --admin'", '`bash -c`'],
      ['true&&git push origin main', 'a push after `&&` with no spaces'],
      ['cd sub\ngit push origin main', 'a push after a newline']
    ])('refuses `%s` (%s)', (command) => {
      expect(runGuard(command, { ghBase: 'main', requiredChecks: ['verify'] }).denied).toBe(true)
    })

    it('refuses a command it cannot parse rather than letting it through', () => {
      const { denied, reason } = runGuard(`gh pr merge 73 --body "unbalanced`)
      expect(denied).toBe(true)
      expect(reason).toContain('No se pudo parsear')
    })
  })

  describe('leaves ordinary work alone', () => {
    it('allows a chained PR whose base is a feature branch', () => {
      expect(runGuard('gh pr merge 80 --squash', { ghBase: 'fabolivark/orca-182' }).denied).toBe(
        false
      )
    })

    it.each([
      'git push origin fabolivark/orca-182-merge-guard',
      'git push --force-with-lease origin HEAD:fabolivark/orca-182-merge-guard',
      'git push -u origin feature',
      'git push -u origin HEAD',
      'gh api repos/ab2webco/orca-oss/git/refs/heads/main',
      'git push upstream main',
      'git push --mirror upstream',
      'gh pr view 73 --json state',
      'gh pr create --base main --title x --body y',
      'git merge --no-ff feature',
      'echo "gh pr merge 73 is the coordinator\'s job"'
    ])('allows `%s`', (command) => {
      const repo = makeRepo()
      git(repo, ['checkout', '--quiet', 'feature'])
      expect(runGuard(command, { cwd: repo }).denied).toBe(false)
    })
  })

  // ORCA-566: el gate vive en GitHub. `--auto` sólo deja que GitHub mergee cuando
  // los checks requeridos de main están verdes; el guard lo admite sólo si existen.
  describe('auto-merge once main requires the PR checks', () => {
    const gated = { ghBase: 'main', requiredChecks: ['verify'] }

    it.each([
      'gh pr merge 73 --auto --squash',
      'gh pr merge 73 --squash --auto',
      'gh pr merge --auto --squash 73',
      'gh pr merge 73 --auto --squash --match-head-commit 0123abc',
      'gh pr merge 73 --auto --squash --match-head-commit=0123abc',
      // ORCA-987: a redirect is the shell's, not gh's.
      'gh pr merge 73 --auto --squash 2>&1',
      'gh pr merge 73 --auto --squash >/tmp/merge.log 2>&1',
      'gh pr merge 73 --auto --squash &>/dev/null',
      'gh pr merge --auto --squash 73 >&2'
    ])('allows `%s`', (command) => {
      expect(runGuard(command, gated).denied).toBe(false)
    })

    it.each([
      ['gh pr merge 73 --squash', 'plain merge'],
      ['gh pr merge 73 --auto --squash --admin', 'admin override'],
      ['gh pr merge 73 --auto --merge', 'merge commit'],
      ['gh pr merge 73 --auto --rebase', 'rebase'],
      ['gh pr merge 73 --auto', 'no merge method'],
      ['gh pr merge 73 --auto -s', 'short squash flag'],
      ['gh pr merge --auto --squash', 'no PR number'],
      ['gh pr merge feature --auto --squash', 'branch selector'],
      ['gh pr merge 73 --auto --squash --delete-branch', 'branch deletion closes stacked PRs'],
      ['gh pr merge 73 --auto --squash --repo other/repo', 'another repository'],
      ['gh pr merge 73 --auto --squash && gh pr merge 74', 'plain merge chained after'],
      ['gh pr merge 73 --auto --squash --admin 2>&1', 'admin override with a redirect'],
      ['gh pr merge 73 --squash >/tmp/merge.log 2>&1', 'plain merge with a redirect']
    ])('refuses `%s` (%s)', (command) => {
      expect(runGuard(command, gated).denied).toBe(true)
    })

    it.each([
      [[], 'no required check'],
      [['static analysis'], 'a different required check'],
      [undefined, 'the ruleset query failed']
    ])('refuses `--auto` when main has %j (%s)', (requiredChecks) => {
      const { denied, reason } = runGuard('gh pr merge 73 --auto --squash', {
        ghBase: 'main',
        requiredChecks
      })
      expect(denied).toBe(true)
      expect(reason).toContain('`verify`')
    })

    // ORCA-1023: with no primary-workspace exemption, the lead's own commands must pass on their
    // merits from the primary checkout on main.
    it.each([
      'gh pr merge 1709 --repo ab2webco/orca-oss --squash --auto --match-head-commit 0123456789abcdef0123456789abcdef01234567',
      'gh pr merge 1709 -R ab2webco/orca-oss --auto --squash',
      `gh api graphql -f query='mutation { dequeuePullRequest(input:{id:"X"}) { clientMutationId } }'`
    ])('allows the lead command `%s` from the primary checkout on main', (command) => {
      const repo = makeRepo('git@github.com:ab2webco/orca-oss.git')
      expect(runGuard(command, { ...gated, cwd: repo, workspacePath: repo }).denied).toBe(false)
    })

    it('still refuses a push to main when the checks are required', () => {
      expect(runGuard('git push origin main', gated).denied).toBe(true)
    })
  })

  describe('the refusal explains itself', () => {
    it('names the guard, the reason and the auto-merge path, and offers no bypass', () => {
      const { reason } = runGuard('git push origin main')
      expect(reason).toContain('main-merge-guard')
      expect(reason).toContain('.claude/hooks/main-merge-guard.py')
      expect(reason).toContain('gh pr merge <n> --auto --squash')
      expect(reason).not.toContain('ORCA-196')
      // Why: el brief lo pide explícito — un mensaje que enseñe cómo saltear la guarda
      // convierte la guarda en un trámite. No hay flag, ni variable, ni archivo de bypass.
      expect(reason).not.toMatch(/bypass|override|--no-verify|export |touch /i)
    })
  })
})
