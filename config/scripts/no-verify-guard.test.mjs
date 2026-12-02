import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const projectDir = resolve(import.meta.dirname, '../..')
const hookScript = join(projectDir, '.claude/hooks/no-verify-guard.py')
const settingsPath = join(projectDir, '.claude/settings.json')
const workingProcessPath = join(projectDir, 'docs/reference/working-process.md')
const prTemplatePath = join(projectDir, '.github/pull_request_template.md')

function runGuard(command) {
  const result = spawnSync('python3', [hookScript], {
    cwd: projectDir,
    encoding: 'utf8',
    input: JSON.stringify({
      tool_name: 'Bash',
      tool_input: { command },
      cwd: projectDir
    }),
    timeout: 20_000
  })
  expect(result.error).toBeUndefined()
  expect(result.status, result.stderr).toBe(0)
  const stdout = result.stdout.trim()
  if (!stdout) {
    return { denied: false, reason: '' }
  }
  const output = JSON.parse(stdout).hookSpecificOutput
  return {
    denied: output.permissionDecision === 'deny',
    reason: output.permissionDecisionReason
  }
}

describe('no-verify guard wiring', () => {
  it('runs on every Bash call, with no `if` filter that a compound command would slip past', () => {
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'))
    const entries = (settings.hooks?.PreToolUse ?? [])
      .filter(({ matcher }) => matcher === 'Bash')
      .flatMap(({ hooks }) => hooks ?? [])
      .filter(({ command }) => command.endsWith('/no-verify-guard.py'))
    expect(entries).toHaveLength(1)
    expect(entries[0].if).toBeUndefined()
  })

  it('is listed with the other guards in working-process.md', () => {
    expect(readFileSync(workingProcessPath, 'utf8')).toMatch(/\| `no-verify-guard\.py` +\|/)
  })

  it('leaves the PR template a risk and rollback section and a Plane ticket line', () => {
    const template = readFileSync(prTemplatePath, 'utf8')
    expect(template).toMatch(/^## Risk and rollback$/m)
    expect(template).toContain('ORCA-')
  })
})

describe.skipIf(process.platform === 'win32')('no-verify guard', () => {
  it.each([
    ['git commit --no-verify -m "x"', '--no-verify'],
    ['git commit -n -m "x"', '-n'],
    ['git commit -anm "x"', '-n'],
    ['git -C ../other commit -qn -m y', '-n'],
    ['git commit --no-veri -m x', '--no-veri'],
    ['git push --no-verify origin HEAD', '--no-verify'],
    ['git push origin --no-verify fabolivark/x', '--no-verify']
  ])('refuses `%s`', (command, flag) => {
    const { denied, reason } = runGuard(command)
    expect(denied).toBe(true)
    expect(reason).toContain(flag)
  })

  it.each([
    'cd packages/x && git commit -n -m "fix: thing"',
    'pnpm lint; git add -A && git commit --no-verify -m wip',
    'git status || git commit -n -m x',
    'git add -A\ngit commit -n -m x',
    'git commit \\\n  --no-verify -m x',
    'git add . && git commit -m "$(cat <<EOF\nbody\nEOF\n)" -n',
    'bash -c "git commit -n -m x"',
    "sh -lc 'cd sub && git commit --no-verify -m x'"
  ])('refuses the flag inside a compound command: %j', (command) => {
    expect(runGuard(command).denied).toBe(true)
  })

  it.each([
    'HUSKY=0 git commit -m x',
    'export HUSKY=0 && git commit -m x',
    'env HUSKY=0 git push origin HEAD',
    'git -c core.hooksPath=/dev/null commit -m x',
    'git -c core.hookspath= commit -m x',
    'git config core.hooksPath /dev/null && git commit -m x',
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/tmp git commit -m x'
  ])('refuses a hook override in the same command: %j', (command) => {
    expect(runGuard(command).denied).toBe(true)
  })

  it.each([
    '"C:\\Program Files\\Git\\cmd\\git.exe" commit --no-verify -m x',
    'git.exe commit -n -m x',
    'cmd /c "git commit -n -m x"',
    'cmd.exe /C git commit --no-verify -m x',
    'set HUSKY=0&& git commit -m x',
    '$env:HUSKY=0; git commit -m x',
    '$env:HUSKY = "0"; git.exe commit -m x',
    'powershell -Command "& \'C:\\Program Files\\Git\\cmd\\git.exe\' commit -n -m x"',
    'pwsh.exe -NoProfile -Command git push --no-verify',
    'wsl -d Ubuntu git commit -n -m x'
  ])('refuses a Windows-style invocation: %j', (command) => {
    expect(runGuard(command).denied).toBe(true)
  })

  it.each([
    'git commit -m "do not use --no-verify here"',
    "git commit -m 'skip -n flags and HUSKY=0 overrides'",
    'git commit -m -n',
    'git commit -mn',
    'git commit -am "x"',
    'git commit -F msg.txt -- -n',
    'git push -n origin HEAD',
    'git push --dry-run origin HEAD',
    'git log -n 3 && git commit -m x',
    'HUSKY=0 pnpm install',
    'git config core.hooksPath .husky/_',
    'git config --get core.hooksPath && git commit -m x',
    'echo "git commit --no-verify" > notes.txt',
    'cat > notes.md <<EOF\ngit commit --no-verify\nEOF',
    'grep -rn "no-verify" .claude/hooks'
  ])('allows `%s`', (command) => {
    expect(runGuard(command)).toEqual({ denied: false, reason: '' })
  })

  it('fails closed on an unparsable command that names the flag', () => {
    expect(runGuard('git commit -m "unterminated --no-verify').denied).toBe(true)
  })

  it('names the skipped hook and what to do, never another way around it', () => {
    const { reason } = runGuard('git commit -n -m x')
    expect(reason).toContain('.husky/pre-commit')
    expect(reason).toContain('pnpm exec lint-staged')
    expect(reason).toMatch(/without it/)
    expect(reason).not.toMatch(/HUSKY|hooksPath|no-ticket|#\s*no-verify|--no-verify/)
  })
})
