import { describe, expect, it } from 'vitest'
import {
  isCodexSharedServerWarningEnabled,
  isCodexTerminalServerIsolationEnabled,
  withCodexTerminalServerIsolationEnv
} from './codex-terminal-server-isolation'
import { codexCommandLineJoinsSharedServer } from './codex-shared-server-command'

describe('Codex terminal server isolation', () => {
  it('stays on for settings written before the switch existed', () => {
    expect(isCodexTerminalServerIsolationEnabled(undefined)).toBe(true)
    expect(isCodexTerminalServerIsolationEnabled({})).toBe(true)
    expect(isCodexTerminalServerIsolationEnabled({ codexTerminalServerIsolation: false })).toBe(
      false
    )
  })

  it('injects nothing while isolation is on, so the wrapper keeps adding --no-daemon', () => {
    const env = { PATH: '/bin' }
    expect(withCodexTerminalServerIsolationEnv(env, {})).toBe(env)
    expect(withCodexTerminalServerIsolationEnv(undefined, {})).toBeUndefined()
  })

  it('opts a new terminal out with ORCA_CODEX_ISOLATE=0 when isolation is off', () => {
    expect(
      withCodexTerminalServerIsolationEnv({ PATH: '/bin' }, { codexTerminalServerIsolation: false })
    ).toEqual({ PATH: '/bin', ORCA_CODEX_ISOLATE: '0' })
    expect(
      withCodexTerminalServerIsolationEnv(undefined, { codexTerminalServerIsolation: false })
    ).toEqual({ ORCA_CODEX_ISOLATE: '0' })
  })

  it('has no warning once sharing is what the user chose', () => {
    expect(isCodexSharedServerWarningEnabled({})).toBe(true)
    expect(isCodexSharedServerWarningEnabled({ codexSharedServerWarning: false })).toBe(false)
    expect(
      isCodexSharedServerWarningEnabled({
        codexTerminalServerIsolation: false,
        codexSharedServerWarning: true
      })
    ).toBe(false)
  })
})

describe('codexCommandLineJoinsSharedServer', () => {
  it('counts an interactive codex as a shared-server client', () => {
    expect(codexCommandLineJoinsSharedServer('codex')).toBe(true)
    expect(codexCommandLineJoinsSharedServer('/opt/homebrew/bin/codex -m gpt-5 "fix it"')).toBe(
      true
    )
    expect(codexCommandLineJoinsSharedServer('node /usr/lib/node_modules/codex.js resume')).toBe(
      true
    )
  })

  it('leaves out a codex that runs its own server or no TUI', () => {
    expect(codexCommandLineJoinsSharedServer('codex --no-daemon')).toBe(false)
    expect(codexCommandLineJoinsSharedServer('codex -c model=o3')).toBe(false)
    expect(codexCommandLineJoinsSharedServer('codex exec "run tests"')).toBe(false)
    expect(codexCommandLineJoinsSharedServer('codex app-server daemon stop')).toBe(false)
    expect(codexCommandLineJoinsSharedServer('claude --resume')).toBe(false)
  })

  it('reads only the first positional as a subcommand, so prompt words stay prompt text', () => {
    expect(codexCommandLineJoinsSharedServer('codex "please exec the plan"')).toBe(true)
    expect(codexCommandLineJoinsSharedServer('codex -m gpt-5 "exec the plan"')).toBe(true)
    // A flag's value is skipped, so the word after it is still the subcommand.
    expect(codexCommandLineJoinsSharedServer('codex -m gpt-5 exec')).toBe(false)
  })
})
