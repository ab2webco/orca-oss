import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  attachAgentSessionAdapterServices,
  resolveClaudeCliPath,
  resolveClaudeStructuredLaunch,
  StructuredChatUnavailableError,
  whenAgentSessionAdapterServicesAttach,
  type AgentSessionAdapterServices
} from './claude-structured-launch'
import { POSIX_KILL_PATTERN_GUARD } from '../pty/kill-pattern-guard-script'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function binDirWithClaude(): string {
  const dir = mkdtempSync(join(tmpdir(), 'orca-claude-bin-'))
  dirs.push(dir)
  const name = process.platform === 'win32' ? 'claude.cmd' : 'claude'
  writeFileSync(join(dir, name), '#!/bin/sh\n')
  chmodSync(join(dir, name), 0o755)
  return dir
}

function adapter(
  overrides: Partial<AgentSessionAdapterServices> = {}
): AgentSessionAdapterServices {
  return {
    prepareClaudeAuth: vi.fn(async () => ({
      envPatch: { CLAUDE_CONFIG_DIR: '/vault/acct-2/auth' },
      stripAuthEnv: true
    })),
    repoConnectionId: () => null,
    claudeCommandOverride: () => null,
    userDataPath: () => null,
    claudeConfigDir: () => null,
    ...overrides
  }
}

describe('resolveClaudeStructuredLaunch', () => {
  it('runs as the pane pin in the worktree with the person own claude', async () => {
    const bin = binDirWithClaude()
    const services = adapter()

    const launch = await resolveClaudeStructuredLaunch(
      { path: '/repo/wt', repoId: 'r1', claudeAccountId: 'acct-2' },
      services,
      { PATH: bin, ANTHROPIC_API_KEY: 'leaked', CLAUDECODE: '1' }
    )

    expect(services.prepareClaudeAuth).toHaveBeenCalledWith({
      runtime: 'host',
      overrideAccountId: 'acct-2'
    })
    expect(launch.cwd).toBe('/repo/wt')
    expect(launch.env.CLAUDE_CONFIG_DIR).toBe('/vault/acct-2/auth')
    expect(launch.env.ANTHROPIC_API_KEY).toBeUndefined()
    expect(launch.env.CLAUDECODE).toBeUndefined()
    expect(launch.pathToClaudeCodeExecutable.startsWith(bin)).toBe(true)
    expect(launch.options?.settingSources).toEqual(['user', 'project', 'local'])
  })

  it.skipIf(process.platform === 'win32')(
    "puts Orca's pkill and killall guard first on the chat's PATH, as in a pane (ORCA-1799)",
    async () => {
      const bin = binDirWithClaude()
      const userData = mkdtempSync(join(tmpdir(), 'orca-user-data-'))
      dirs.push(userData)

      const launch = await resolveClaudeStructuredLaunch(
        { path: '/repo/wt', repoId: 'r1' },
        adapter({ userDataPath: () => userData }),
        { PATH: `${bin}:/usr/bin:/bin` }
      )

      const shimDir = join(userData, 'orca-gh-pr-cap', 'posix')
      expect(launch.env.PATH).toBe(`${shimDir}:${bin}:/usr/bin:/bin`)
      for (const tool of ['pkill', 'killall']) {
        const found = spawnSync('/bin/sh', ['-c', `command -v ${tool}`], {
          env: launch.env,
          encoding: 'utf8'
        })
        expect(found.stdout.trim()).toBe(join(shimDir, tool))
        expect(readFileSync(join(shimDir, tool), 'utf8')).toBe(POSIX_KILL_PATTERN_GUARD)
      }
      expect(launch.pathToClaudeCodeExecutable).toBe(join(bin, 'claude'))
    }
  )

  it('keeps an SSH worktree on its terminal chat', async () => {
    await expect(
      resolveClaudeStructuredLaunch(
        { path: '/remote/wt', repoId: 'r1' },
        adapter({ repoConnectionId: () => 'ssh-1' }),
        { PATH: '' }
      )
    ).rejects.toBeInstanceOf(StructuredChatUnavailableError)
  })

  it('says so when claude is not on PATH', async () => {
    await expect(
      resolveClaudeStructuredLaunch({ path: '/repo/wt', repoId: 'r1' }, adapter(), { PATH: '' })
    ).rejects.toThrow(/not found on PATH/)
  })
})

describe('resolveClaudeCliPath', () => {
  it('prefers an absolute saved command and ignores a relative one', () => {
    const bin = binDirWithClaude()
    const name = process.platform === 'win32' ? 'claude.cmd' : 'claude'

    expect(resolveClaudeCliPath(join(bin, name), '')).toBe(join(bin, name))
    expect(resolveClaudeCliPath('claude-custom', bin)).toBe(join(bin, name))
    expect(resolveClaudeCliPath(join(bin, 'missing'), bin)).toBeNull()
  })
})

describe('whenAgentSessionAdapterServicesAttach', () => {
  afterEach(() => attachAgentSessionAdapterServices(null))

  it('runs at attach, at once when already attached, and never on a detach', () => {
    const services = {
      prepareClaudeAuth: vi.fn(),
      repoConnectionId: () => null,
      claudeCommandOverride: () => null,
      userDataPath: () => null,
      claudeConfigDir: () => null
    } as unknown as AgentSessionAdapterServices
    const early = vi.fn()
    whenAgentSessionAdapterServicesAttach(early)
    expect(early).not.toHaveBeenCalled()
    attachAgentSessionAdapterServices(services)
    expect(early).toHaveBeenCalledTimes(1)

    const late = vi.fn()
    whenAgentSessionAdapterServicesAttach(late)
    expect(late).toHaveBeenCalledTimes(1)

    attachAgentSessionAdapterServices(null)
    expect(early).toHaveBeenCalledTimes(1)
  })
})
