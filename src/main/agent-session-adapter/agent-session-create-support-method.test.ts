import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { ALL_RPC_METHODS } from '../runtime/rpc/methods'
import { agentSessionCreateSupportMethod } from './agent-session-create-support-method'
import type { AgentSessionAdapterServices } from './claude-structured-launch'
import type { CodexChatServices } from './codex-structured-launch'

function binWith(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'create-support-'))
  const cli = join(dir, process.platform === 'win32' ? `${name}.cmd` : name)
  writeFileSync(cli, '')
  chmodSync(cli, 0o755)
  return dir
}

const binWithClaude = (): string => binWith('claude')

function harness(opts: { ssh?: boolean; path?: string; worktreePath?: string } = {}) {
  const repoConnectionId = (repoId: string) => (opts.ssh && repoId === 'r1' ? 'ssh-1' : null)
  const services: AgentSessionAdapterServices = {
    prepareClaudeAuth: vi.fn(),
    repoConnectionId,
    claudeCommandOverride: () => null,
    userDataPath: () => null,
    claudeConfigDir: () => null
  }
  const codexServices: CodexChatServices = {
    prepareCodexHome: vi.fn(() => null),
    repoConnectionId,
    codexCommandOverride: () => null
  }
  const method = agentSessionCreateSupportMethod(
    () => services,
    () => opts.path,
    () => codexServices
  )
  const runtime = {
    showManagedWorktree: vi.fn(async () => ({
      path: opts.worktreePath ?? '/repo/wt',
      repoId: 'r1'
    }))
  }
  const ask = (params: Record<string, unknown>) =>
    method.handler(
      method.params!.parse({ worktree: 'id:r1::/repo/wt', ...params }),
      {
        runtime
      } as unknown as RpcContext,
      () => {}
    )
  return { ask, runtime }
}

describe('agentSession.createSupport', () => {
  it('is served, so upstream does not read method_not_found as a decline', () => {
    const served = ALL_RPC_METHODS.find(
      (method: RpcAnyMethod) => method.name === 'agentSession.createSupport'
    )
    expect(served).toBeDefined()
  })

  it('supports Claude in a local worktree whose CLI is on PATH', async () => {
    const h = harness({ path: binWithClaude() })
    await expect(h.ask({ agent: 'claude' })).resolves.toEqual({ supported: true })
    expect(h.runtime.showManagedWorktree).toHaveBeenCalledWith('id:r1::/repo/wt')
  })

  it('declines an SSH worktree as remote, even with the CLI on PATH', async () => {
    const h = harness({ ssh: true, path: binWithClaude() })
    await expect(h.ask({ agent: 'claude' })).resolves.toEqual({
      supported: false,
      reason: 'remote'
    })
  })

  it('declines with chat-program when Claude Code is not installed', async () => {
    const h = harness({ path: mkdtempSync(join(tmpdir(), 'create-support-empty-')) })
    await expect(h.ask({ agent: 'claude' })).resolves.toEqual({
      supported: false,
      reason: 'chat-program'
    })
  })

  it('supports Codex in a local worktree whose CLI is on PATH', async () => {
    const h = harness({ path: binWith('codex') })
    await expect(h.ask({ agent: 'codex' })).resolves.toEqual({ supported: true })
  })

  it('keeps an SSH or WSL Codex worktree on its terminal', async () => {
    const ssh = harness({ ssh: true, path: binWith('codex') })
    await expect(ssh.ask({ agent: 'codex' })).resolves.toEqual({
      supported: false,
      reason: 'remote'
    })
    const wsl = harness({ path: binWith('codex'), worktreePath: '//wsl.localhost/Ubuntu/repo' })
    await expect(wsl.ask({ agent: 'codex' })).resolves.toEqual({
      supported: false,
      reason: 'remote'
    })
  })

  it('declines Codex with chat-program when its CLI is not installed', async () => {
    // Why HOME: the lookup also reads version-manager folders under the home.
    vi.stubEnv('HOME', mkdtempSync(join(tmpdir(), 'create-support-home-')))
    const h = harness({ path: mkdtempSync(join(tmpdir(), 'create-support-empty-')) })
    await expect(h.ask({ agent: 'codex' })).resolves.toEqual({
      supported: false,
      reason: 'chat-program'
    })
    vi.unstubAllEnvs()
  })
})
