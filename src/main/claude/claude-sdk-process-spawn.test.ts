import { PassThrough } from 'node:stream'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UnsafeWindowsBatchArgumentsError } from '../../shared/windows-batch-spawn'
import { claudeSdkLaunchEnv } from './claude-sdk-launch-env'
import { createClaudeSdkProcessSpawn, type ClaudeSdkSpawner } from './claude-sdk-process-spawn'

const FAKE_CLI = join(__dirname, '__tests__', 'fake-claude-stream-json-cli.mjs')

type FakeCliReport = {
  argv: string[]
  claudeConfigDir: string | null
  anthropicApiKey: string | null
  claudeCodeSessionId: string | null
  entrypoint: string | null
  pkill: string | null
}

function recordingSpawner(): {
  spawnImpl: ClaudeSdkSpawner
  calls: { command: string; args: readonly string[] }[]
  stderr: PassThrough
} {
  const calls: { command: string; args: readonly string[] }[] = []
  const stderr = new PassThrough()
  const spawnImpl: ClaudeSdkSpawner = (command, args) => {
    calls.push({ command, args })
    return { stderr } as unknown as ChildProcessWithoutNullStreams
  }
  return { spawnImpl, calls, stderr }
}

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!

function onPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { configurable: true, value: platform })
}

describe('createClaudeSdkProcessSpawn', () => {
  const dirs: string[] = []
  afterEach(() => {
    Object.defineProperty(process, 'platform', realPlatform)
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('starts a real SDK session through Orca under the pane account env', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'orca-sdk-spawn-'))
    dirs.push(cwd)
    const vault = join(cwd, 'claude-accounts', 'acct-1', 'auth')
    const env = claudeSdkLaunchEnv(
      {
        ...process.env,
        ANTHROPIC_API_KEY: 'sk-inherited',
        CLAUDE_CODE_SESSION_ID: 'parent-session',
        FAKE_CLAUDE_STDERR: 'warming up\n'
      },
      { envPatch: { CLAUDE_CONFIG_DIR: vault }, stripAuthEnv: true },
      { userDataPath: cwd }
    )
    const spawner = createClaudeSdkProcessSpawn()
    const session = query({
      prompt: 'report your launch',
      options: {
        cwd,
        env,
        pathToClaudeCodeExecutable: FAKE_CLI,
        executable: 'node',
        settingSources: [],
        spawnClaudeCodeProcess: spawner.spawn
      }
    })
    let resultText: string | null = null
    for await (const message of session) {
      if (message.type === 'result' && message.subtype === 'success') {
        resultText = message.result
      }
    }
    const report = JSON.parse(resultText ?? 'null') as FakeCliReport
    expect(report.claudeConfigDir).toBe(vault)
    expect(report.anthropicApiKey).toBeNull()
    expect(report.claudeCodeSessionId).toBeNull()
    expect(report.entrypoint).toBe('sdk-ts')
    expect(report.argv).toEqual(expect.arrayContaining(['--input-format', 'stream-json']))
    expect(spawner.stderrTail()).toContain('warming up')
    if (process.platform !== 'win32') {
      expect(report.pkill).toBe(join(cwd, 'orca-gh-pr-cap', 'posix', 'pkill'))
    }
  })

  it('routes a Windows .cmd shim through cmd.exe and keeps a native binary direct', () => {
    const { spawnImpl, calls } = recordingSpawner()
    onPlatform('win32')
    const spawner = createClaudeSdkProcessSpawn({ spawnImpl })
    const base = { env: {}, signal: new AbortController().signal }
    spawner.spawn({ ...base, command: 'C:\\npm\\claude.cmd', args: ['--print'] })
    spawner.spawn({ ...base, command: 'C:\\bin\\claude.exe', args: ['--print'] })
    expect(calls[0]?.command).toMatch(/cmd(\.exe)?$/i)
    expect(calls[0]?.args).toEqual(['/d', '/c', 'C:\\npm\\claude.cmd', '--print'])
    expect(calls[1]).toEqual({ command: 'C:\\bin\\claude.exe', args: ['--print'] })
  })

  it('refuses argv cmd.exe would reparse instead of running it', () => {
    const { spawnImpl, calls } = recordingSpawner()
    onPlatform('win32')
    const spawner = createClaudeSdkProcessSpawn({ spawnImpl })
    expect(() =>
      spawner.spawn({
        command: 'C:\\npm\\claude.cmd',
        args: ['--mcp-config', '{"mcpServers":{}}'],
        env: {},
        signal: new AbortController().signal
      })
    ).toThrow(UnsafeWindowsBatchArgumentsError)
    expect(calls).toEqual([])
  })

  it('drains stderr into a bounded tail', () => {
    const { spawnImpl, stderr } = recordingSpawner()
    const seen: string[] = []
    const spawner = createClaudeSdkProcessSpawn({
      spawnImpl,
      onStderr: (chunk) => seen.push(chunk)
    })
    spawner.spawn({ command: 'claude', args: [], env: {}, signal: new AbortController().signal })
    stderr.write('x'.repeat(10_000))
    stderr.write('last line')
    expect(seen.join('')).toHaveLength(10_009)
    expect(spawner.stderrTail()).toHaveLength(8192)
    expect(spawner.stderrTail().endsWith('last line')).toBe(true)
  })
})

describe('claudeSdkLaunchEnv', () => {
  it('leaves a Windows chat PATH alone, since only POSIX shells have the kill guard', () => {
    const applyShims = vi.fn(() => true)
    claudeSdkLaunchEnv(
      { Path: 'C:\\bin' },
      { envPatch: {}, stripAuthEnv: false },
      { userDataPath: 'C:\\orca', platform: 'win32', applyShims }
    )
    expect(applyShims).not.toHaveBeenCalled()
  })

  it('keeps auth env when the account does not strip it', () => {
    const env = claudeSdkLaunchEnv(
      { ANTHROPIC_API_KEY: 'sk-user', CLAUDECODE: '1', UNSET: undefined },
      { envPatch: {}, stripAuthEnv: false },
      { userDataPath: null }
    )
    expect(env).toEqual({ ANTHROPIC_API_KEY: 'sk-user' })
  })
})
