import { describe, expect, it, vi } from 'vitest'
import { withPlannedAgentLaunch } from './pty-spawn-agent-launch'

const planned = {
  command: 'claude --model opus',
  env: { ORCA_PANE: '1' },
  launchConfig: { agentType: 'claude' } as never,
  launchAgent: 'claude' as const,
  startupCommandDelivery: { kind: 'shell-ready' } as never
}

function planner() {
  return { planAgentPaneLaunch: vi.fn(async () => planned) }
}

const launch = {
  agent: 'claude',
  target: { kind: 'existing', worktree: 'id:wt-1' },
  agentArgs: '--verbose',
  cwd: '/repo',
  sessionOptions: { model: 'opus', thinking: 'false' },
  launchSource: 'new-tab'
}

describe('withPlannedAgentLaunch', () => {
  it('leaves a spawn without an agent launch as it is', async () => {
    const args = { cols: 80, rows: 24, command: 'ls', worktreeId: 'wt-1' }
    const host = planner()
    await expect(withPlannedAgentLaunch(args, host)).resolves.toBe(args)
    expect(host.planAgentPaneLaunch).not.toHaveBeenCalled()
  })

  it("runs the host's planned command in place of the pane's empty one", async () => {
    const host = planner()
    const result = await withPlannedAgentLaunch(
      {
        cols: 80,
        rows: 24,
        command: '',
        env: { KEEP: 'yes' },
        worktreeId: 'wt-1',
        tabId: 'tab-1',
        telemetry: { agent_kind: 'claude' },
        agentLaunch: { launch, suppressStartupUpdatePrompt: true }
      },
      host
    )

    expect(host.planAgentPaneLaunch).toHaveBeenCalledWith('wt-1', {
      agent: 'claude',
      agentArgs: '--verbose',
      sessionOptions: { model: 'opus', thinking: 'false' }
    })
    expect(result).toEqual({
      cols: 80,
      rows: 24,
      worktreeId: 'wt-1',
      tabId: 'tab-1',
      command: 'claude --model opus',
      env: { KEEP: 'yes', ORCA_PANE: '1' },
      launchConfig: planned.launchConfig,
      launchAgent: 'claude',
      startupCommandDelivery: planned.startupCommandDelivery
    })
  })

  it('keeps an SSH pane its own delivery, as upstream does', async () => {
    const own = { kind: 'renderer' }
    const result = await withPlannedAgentLaunch(
      {
        worktreeId: 'wt-1',
        connectionId: 'ssh-1',
        startupCommandDelivery: own,
        agentLaunch: { launch }
      },
      planner()
    )
    expect(result.startupCommandDelivery).toBe(own)
  })

  it('refuses a launch for another worktree, a prompt, an unknown agent or extra fields', async () => {
    const bad = [
      { launch: { ...launch, target: { kind: 'existing', worktree: 'id:wt-2' } } },
      { launch: { ...launch, prompt: { text: 'hi', delivery: 'submit' } } },
      { launch: { ...launch, agent: 'not-an-agent' } },
      { launch: { ...launch, target: { kind: 'create-worktree', repo: 'r', name: 'n' } } },
      { launch, extraAgentArgs: '--yolo' },
      { launch, startupPromptCarry: 'force-line' },
      null
    ]
    for (const agentLaunch of bad) {
      const host = planner()
      await expect(
        withPlannedAgentLaunch({ worktreeId: 'wt-1', command: '', agentLaunch }, host)
      ).rejects.toThrow('agent_launch_request_invalid')
      expect(host.planAgentPaneLaunch).not.toHaveBeenCalled()
    }
  })

  it('fails the spawn when no host can plan it, never a bare shell', async () => {
    await expect(
      withPlannedAgentLaunch(
        { worktreeId: 'wt-1', command: '', agentLaunch: { launch } },
        undefined
      )
    ).rejects.toThrow('runtime_unavailable')
    const failing = {
      planAgentPaneLaunch: vi.fn(async () => {
        throw new Error('Could not build launch command for claude.')
      })
    }
    await expect(
      withPlannedAgentLaunch({ worktreeId: 'wt-1', command: '', agentLaunch: { launch } }, failing)
    ).rejects.toThrow('Could not build launch command for claude.')
  })
})
