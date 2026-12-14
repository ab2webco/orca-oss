import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'

function createRuntime(settings: Record<string, unknown> = {}) {
  const runtime = new OrcaRuntimeService({
    getSettings: () => ({
      disabledTuiAgents: [],
      agentCmdOverrides: { claude: 'host-claude' },
      agentDefaultArgs: { claude: '--host-default' },
      agentDefaultEnv: { claude: { HOST_PROFILE: 'true' } },
      ...settings
    })
  } as never)
  const internal = runtime as unknown as {
    resolveTerminalWorkspaceLaunchScope: ReturnType<typeof vi.fn>
    markLocalWorkspaceTrustedForAgent: ReturnType<typeof vi.fn>
    markRemoteWorkspaceTrustedForAgent: ReturnType<typeof vi.fn>
  }
  internal.resolveTerminalWorkspaceLaunchScope = vi.fn(async () => ({
    id: 'worktree-1',
    path: '/tmp/worktree-1',
    connectionId: null,
    repo: null,
    folderWorkspace: null
  }))
  internal.markLocalWorkspaceTrustedForAgent = vi.fn()
  internal.markRemoteWorkspaceTrustedForAgent = vi.fn()
  return { runtime, internal }
}

describe('planAgentPaneLaunch', () => {
  it("plans the worktree's agent with Settings' command, args and env, and trusts the folder", async () => {
    const { runtime, internal } = createRuntime()

    const planned = await runtime.planAgentPaneLaunch('worktree-1', { agent: 'claude' })

    expect(internal.resolveTerminalWorkspaceLaunchScope).toHaveBeenCalledWith('id:worktree-1')
    expect(planned.command).toMatch(/^host-claude .*--host-default/)
    expect(planned.env).toMatchObject({ HOST_PROFILE: 'true' })
    expect(planned.launchAgent).toBe('claude')
    expect(internal.markLocalWorkspaceTrustedForAgent).toHaveBeenCalledWith(
      'claude',
      '/tmp/worktree-1'
    )
  })

  it("uses the launch's own args and session options over Settings' defaults", async () => {
    const { runtime } = createRuntime()

    const own = await runtime.planAgentPaneLaunch('worktree-1', {
      agent: 'claude',
      agentArgs: '--permission-mode plan',
      sessionOptions: { model: 'opus' }
    })
    expect(own.command).toMatch(/'--model' 'opus'/)
    expect(own.command).toMatch(/'--permission-mode' 'plan'/)
    expect(own.command).not.toContain('--host-default')

    const none = await runtime.planAgentPaneLaunch('worktree-1', {
      agent: 'claude',
      agentArgs: null
    })
    expect(none.command).not.toContain('--host-default')
  })

  it('refuses a disabled agent instead of planning a bare shell', async () => {
    const { runtime } = createRuntime({ disabledTuiAgents: ['claude'] })
    await expect(runtime.planAgentPaneLaunch('worktree-1', { agent: 'claude' })).rejects.toThrow(
      'Selected agent is disabled'
    )
  })
})
