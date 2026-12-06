import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const hooksDir = join(resolve(import.meta.dirname, '../..'), '.claude/hooks')

const DRIVER = `
import json, sys
sys.path.insert(0, sys.argv[1])
from command_text import gh_subcommand, simple_commands
out = []
for command in json.load(sys.stdin):
    try:
        cmds = simple_commands(command)
        out.append({"commands": [{"env": c.env, "words": c.words} for c in cmds],
                    "gh": [gh_subcommand(c.words) for c in cmds]})
    except ValueError as error:
        out.append({"error": str(error)})
print(json.dumps(out))
`

function parse(command) {
  const result = spawnSync('python3', ['-c', DRIVER, hooksDir], {
    encoding: 'utf8',
    input: JSON.stringify([command]),
    timeout: 20_000
  })
  expect(result.status, result.stderr).toBe(0)
  return JSON.parse(result.stdout)[0]
}

const words = (command) => parse(command).commands.map((c) => c.words)

describe('command_text.simple_commands', () => {
  // ORCA-1023: each of these hid `gh pr merge` from main-merge-guard, which split on spaces only.
  it.each([
    ['cd x\ngh pr merge 5', 'a newline'],
    ['true&&gh pr merge 5', 'an operator with no spaces'],
    ['if true; then gh pr merge 5; fi', '`then`'],
    ['while :; do gh pr merge 5; done', '`do`'],
    ['! gh pr merge 5', '`!`'],
    ["bash -c 'gh pr merge 5'", '`bash -c`'],
    ["sh -lc 'cd x && gh pr merge 5'", '`sh -lc`'],
    ['echo `gh pr merge 5`', 'a backtick substitution'],
    ['x=$(gh pr merge 5)', 'a `$(…)` substitution'],
    ['# merging now\ngh pr merge 5', 'a comment line before it'],
    [
      'FOO=1 env -u X GH_REPO=a/b timeout 30 sudo -u me nohup gh pr merge 5',
      'prefixes and wrappers'
    ],
    ['cmd /c "gh pr merge 5"', '`cmd /c`'],
    ['pwsh -NoProfile -Command gh pr merge 5', '`pwsh -Command`'],
    ['wsl -d Ubuntu gh pr merge 5', '`wsl`'],
    ['gh pr merge 5 2>&1 | tee log', 'a redirect and a pipe'],
    ['echo x | xargs -n 1 gh pr merge 5', '`xargs`']
  ])('finds the merge after %s (%s)', (command) => {
    expect(words(command)).toContainEqual(expect.arrayContaining(['gh', 'pr', 'merge', '5']))
  })

  // ORCA-1023: board-state-guard read `gh pr create` inside a quoted argument as a command.
  it.each([
    'rg "a | gh pr create" docs',
    "git log --grep 'x; gh pr create'",
    'echo "step && gh pr merge 5"',
    'cat > notes.md <<EOF\ngh pr merge 5\nEOF',
    'echo done # then gh pr merge 5',
    'command -v gh'
  ])('finds no gh command in %j', (command) => {
    expect(parse(command).gh.filter(Boolean)).toEqual([])
  })

  it('keeps prefix assignments, including PowerShell ones, and a bare assignment', () => {
    expect(parse('$env:HUSKY=0; GH_REPO=o/r env X=1 gh pr view').commands).toEqual([
      { env: { HUSKY: '0' }, words: [] },
      { env: { GH_REPO: 'o/r', X: '1' }, words: ['gh', 'pr', 'view'] }
    ])
  })

  it('keeps a backslash in double quotes unless it escapes a shell character', () => {
    expect(words('"C:\\Program Files\\git.exe" commit -m "say \\"hi\\""')).toEqual([
      ['C:\\Program Files\\git.exe', 'commit', '-m', 'say "hi"']
    ])
  })

  it('joins a backslash-newline into one command and keeps `a#b` a word', () => {
    expect(words('gh pr \\\n  merge 5 a#b')).toEqual([['gh', 'pr', 'merge', '5', 'a#b']])
  })

  it('raises on an unterminated quote so a guard can fail closed', () => {
    expect(parse('gh pr merge 5 --body "open').error).toBeTruthy()
  })
})

describe('command_text.gh_subcommand', () => {
  it.each([
    ['gh pr merge 5 --auto', ['5', '--auto']],
    ['gh pr -R o/r merge 5', ['-R', 'o/r', '5']],
    ['gh -R o/r pr merge 5', ['-R', 'o/r', '5']],
    ['gh pr --repo=o/r merge 5', ['--repo=o/r', '5']],
    ['/usr/local/bin/gh pr merge 5', ['5']]
  ])('reads %j as `pr merge` with %j', (command, args) => {
    expect(parse(command).gh[0]).toEqual([['pr', 'merge'], args])
  })

  it('is null for a program that is not gh', () => {
    expect(parse('git pr merge 5').gh[0]).toBeNull()
  })
})
