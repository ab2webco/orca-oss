import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentPaneLaunchRequest } from '../../../../shared/agent-launch/contracts/agent-pane-launch-request'
import { installIpcPtyWindow, restorePtySpecWindow } from './pty-transport-test-harness'

const LAUNCH = {
  launch: {
    agent: 'claude',
    target: { worktree: 'id:wt-1', existing: 'pane-leaf-1' }
  }
} as unknown as AgentPaneLaunchRequest

describe('createIpcPtyTransport agent pane launch', () => {
  const originalWindow = (globalThis as { window?: typeof window }).window

  beforeEach(() => {
    vi.resetModules()
    installIpcPtyWindow(originalWindow, { data: () => {}, exit: () => {} })
  })

  afterEach(() => {
    restorePtySpecWindow(originalWindow)
  })

  it("hands the host the pane's agent launch and a saved resume's origin on a fresh spawn", async () => {
    const { createIpcPtyTransport } = await import('./pty-transport')
    const spawn = window.api.pty.spawn as unknown as ReturnType<typeof vi.fn>
    const transport = createIpcPtyTransport({ agentLaunch: LAUNCH, resumeOrigin: 'saved' })

    await transport.connect({ url: '', callbacks: {} })

    expect(spawn).toHaveBeenCalledWith(
      expect.objectContaining({ agentLaunch: LAUNCH, resumeOrigin: 'saved' })
    )
    transport.disconnect()
  })

  it('never replans the launch when the pane adopts its running session', async () => {
    const { createIpcPtyTransport } = await import('./pty-transport')
    const spawn = window.api.pty.spawn as unknown as ReturnType<typeof vi.fn>
    const transport = createIpcPtyTransport({ agentLaunch: LAUNCH })

    await transport.connect({ url: '', callbacks: {}, sessionId: 'session-1' })

    expect(spawn).toHaveBeenCalledWith(expect.not.objectContaining({ agentLaunch: LAUNCH }))
    transport.disconnect()
  })

  it('sends neither field for an ordinary terminal', async () => {
    const { createIpcPtyTransport } = await import('./pty-transport')
    const spawn = window.api.pty.spawn as unknown as ReturnType<typeof vi.fn>
    const transport = createIpcPtyTransport({ command: 'ls' })

    await transport.connect({ url: '', callbacks: {} })

    const args = spawn.mock.calls[0]![0] as Record<string, unknown>
    expect(args).not.toHaveProperty('agentLaunch')
    expect(args).not.toHaveProperty('resumeOrigin')
    transport.disconnect()
  })
})
