import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, args: unknown) => Promise<void>>(),
  markCodexProjectTrusted: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: {
    removeHandler: vi.fn(),
    handle: (channel: string, handler: (event: unknown, args: unknown) => Promise<void>) =>
      mocks.handlers.set(channel, handler)
  }
}))
vi.mock('../agent-trust-presets', () => ({
  markCodexProjectTrusted: mocks.markCodexProjectTrusted,
  markCopilotFolderTrusted: vi.fn(),
  markCursorWorkspaceTrusted: vi.fn()
}))
vi.mock('../remote-agent-trust-presets', () => ({ markRemoteAgentWorkspaceTrusted: vi.fn() }))

const { registerAgentTrustHandlers } = await import('./agent-trust')

function markTrusted(): Promise<void> {
  const handler = mocks.handlers.get('agentTrust:markTrusted')
  if (!handler) {
    throw new Error('agentTrust:markTrusted was not registered')
  }
  return handler({}, { preset: 'codex', workspacePath: '/repo/wt' })
}

describe('agentTrust:markTrusted', () => {
  beforeEach(() => {
    mocks.handlers.clear()
    mocks.markCodexProjectTrusted.mockReset()
  })

  it('trusts the folder before the agent starts by default', async () => {
    registerAgentTrustHandlers(() => ({ agentWorkspaceTrustEnabled: true }))
    await markTrusted()
    expect(mocks.markCodexProjectTrusted).toHaveBeenCalledWith('/repo/wt')
  })

  it('writes nothing when Settings > Agents turns Trust the folder off', async () => {
    registerAgentTrustHandlers(() => ({ agentWorkspaceTrustEnabled: false }))
    await markTrusted()
    expect(mocks.markCodexProjectTrusted).not.toHaveBeenCalled()
  })
})
