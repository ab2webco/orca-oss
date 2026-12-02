import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findDeadHookScripts, pluginNameFromScriptPath } from './dead-hook-scripts'

const DEAD_GATE =
  '/tmp/orca-fresh-profile.abc/plugins/ab2web.orca-jev-advisor/e5c6/adapters/claude/gate-bash.ts'
const LIVE_HINT = '/Users/me/.claude/skills/orca-sonar/search-hint.mjs'

// The shape a deleted dev profile left behind on 2026-11-06 (ORCA-1113).
const SETTINGS = {
  hooks: {
    PreToolUse: [
      {
        matcher: 'Bash',
        hooks: [
          {
            type: 'command',
            command: '/usr/local/bin/node',
            args: [DEAD_GATE],
            statusMessage: 'orca-jev-advisor: asking Jev before running this command'
          },
          { type: 'command', command: '/usr/local/bin/node', args: [LIVE_HINT, '/profile'] }
        ]
      },
      {
        hooks: [
          {
            type: 'command',
            command: 'if [ -f "$HOME/.orca/agent-hooks/claude-hook.sh" ]; then :; fi'
          }
        ]
      }
    ],
    Stop: [
      { hooks: [{ type: 'command', command: 'node "/gone/plugins/cache/mkt/memo/1.0/stop.mjs"' }] }
    ]
  }
}

const exists = (path: string): boolean => path === LIVE_HINT

describe('findDeadHookScripts', () => {
  it('names each hook whose script file is gone, with its plugin', () => {
    expect(findDeadHookScripts('/home/.claude/settings.json', SETTINGS, exists)).toEqual([
      {
        settingsPath: '/home/.claude/settings.json',
        event: 'PreToolUse',
        name: 'orca-jev-advisor: asking Jev before running this command',
        plugin: 'ab2web.orca-jev-advisor',
        scriptPath: DEAD_GATE
      },
      {
        settingsPath: '/home/.claude/settings.json',
        event: 'Stop',
        name: 'stop.mjs',
        plugin: 'memo',
        scriptPath: '/gone/plugins/cache/mkt/memo/1.0/stop.mjs'
      }
    ])
  })

  it('ignores binaries, data arguments and paths that resolve at run time', () => {
    expect(findDeadHookScripts('/s.json', SETTINGS, () => true)).toEqual([])
    const runtimeOnly = {
      hooks: {
        Stop: [{ hooks: [{ type: 'command', command: '${CLAUDE_PLUGIN_ROOT}/hooks/stop.mjs' }] }]
      }
    }
    expect(findDeadHookScripts('/s.json', runtimeOnly, () => false)).toEqual([])
  })

  it('reads a Windows script path', () => {
    const settings = {
      hooks: {
        Stop: [{ hooks: [{ command: 'node.exe', args: ['C:\\Orca\\plugins\\x.y\\h\\stop.cjs'] }] }]
      }
    }
    expect(findDeadHookScripts('s', settings, () => false)).toMatchObject([
      { plugin: 'x.y', name: 'stop.cjs' }
    ])
  })

  it('returns nothing for settings without hooks or with a malformed shape', () => {
    expect(findDeadHookScripts('s', null, () => false)).toEqual([])
    expect(findDeadHookScripts('s', { hooks: { Stop: 'x' } }, () => false)).toEqual([])
  })
})

// ORCA-1543: a stale settings file on a paired host named a script the repo had deleted.
describe('findDeadHookScripts with the session folder', () => {
  const PROJECT = '/work/orca-1543'
  const hook = (command: string) => ({
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command }] }] }
  })
  const missingUnder = (path: string): boolean => !path.startsWith(`${PROJECT}/.claude/hooks/`)

  it('resolves $CLAUDE_PROJECT_DIR and reports the missing script', () => {
    const settings = hook('$CLAUDE_PROJECT_DIR/.claude/hooks/pre-release-upstream-check.sh')
    expect(
      findDeadHookScripts('/w/.claude/settings.local.json', settings, missingUnder, {
        projectDir: PROJECT
      })
    ).toEqual([
      {
        settingsPath: '/w/.claude/settings.local.json',
        event: 'PreToolUse',
        name: 'pre-release-upstream-check.sh',
        plugin: null,
        scriptPath: `${PROJECT}/.claude/hooks/pre-release-upstream-check.sh`
      }
    ])
    expect(findDeadHookScripts('s', settings, missingUnder)).toEqual([])
  })

  it('resolves the braced, defaulted, quoted and relative spellings', () => {
    for (const command of [
      'bash ${CLAUDE_PROJECT_DIR}/.claude/hooks/a.sh --once',
      'node "${CLAUDE_PROJECT_DIR:-.}/.claude/hooks/a.sh"',
      'python3 "$CLAUDE_PROJECT_DIR"/.claude/hooks/a.sh'
    ]) {
      expect(
        findDeadHookScripts('s', hook(command), () => false, { projectDir: PROJECT }).map(
          (dead) => dead.scriptPath
        )
      ).toEqual([`${PROJECT}/.claude/hooks/a.sh`])
    }
    expect(
      findDeadHookScripts('s', hook('.claude/hooks/a.sh'), () => false, {
        projectDir: PROJECT
      }).map((dead) => dead.scriptPath)
    ).toEqual([join(PROJECT, '.claude/hooks/a.sh')])
  })

  it('does not read a quoted variable as the absolute path after it', () => {
    const settings = hook('python3 "$CLAUDE_PROJECT_DIR"/.claude/hooks/a.py')
    expect(findDeadHookScripts('s', settings, () => false)).toEqual([])
  })

  it('keeps a script that exists and paths under other variables', () => {
    const settings = hook('$CLAUDE_PROJECT_DIR/.claude/hooks/a.sh; $HOME/hooks/b.sh')
    expect(findDeadHookScripts('s', settings, () => true, { projectDir: PROJECT })).toEqual([])
    expect(
      findDeadHookScripts('s', hook('$HOME/hooks/b.sh'), () => false, { projectDir: PROJECT })
    ).toEqual([])
  })
})

describe('pluginNameFromScriptPath', () => {
  it('reads Orca plugin, Claude plugin cache and skill folders', () => {
    expect(pluginNameFromScriptPath(DEAD_GATE)).toBe('ab2web.orca-jev-advisor')
    expect(pluginNameFromScriptPath('/h/.claude/plugins/cache/mkt/engram/2.1/a.mjs')).toBe('engram')
    expect(pluginNameFromScriptPath(LIVE_HINT)).toBe('orca-sonar')
    expect(pluginNameFromScriptPath('/opt/hooks/a.sh')).toBeNull()
  })
})
