import { beforeEach, describe, expect, it, vi } from 'vitest'

const upstream = vi.hoisted(() => ({
  launch: vi.fn(),
  route: vi.fn(),
  settings: { experimentalNativeChat: true } as { experimentalNativeChat?: boolean }
}))
vi.mock('@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab', () => ({
  launchAgentInNewTabWithOutcome: upstream.launch
}))
vi.mock('@/lib/agent-session/launch/routing/agent-launch-routing', () => ({
  resolveAgentLaunchRoute: upstream.route
}))
vi.mock('@/lib/agent-session/launch/routing/agent-launch-route-input', () => ({
  buildAgentLaunchRouteInput: () => ({})
}))
vi.mock('@/store', () => ({ useAppStore: { getState: () => ({ settings: upstream.settings }) } }))

import {
  launchAgentAsStructuredChat,
  launchesAsStructuredChat
} from './launch-agent-structured-route'

const arm = vi.fn()

describe('structured launch route accounts', () => {
  beforeEach(() => {
    arm.mockReset()
    upstream.launch.mockReset()
    upstream.route.mockReset().mockReturnValue('structured-native-chat')
    upstream.settings = { experimentalNativeChat: true }
    vi.stubGlobal('window', { api: { runtime: { armStructuredCreateAccount: arm } } })
  })

  it('arms a hand-picked account before upstream creates the session', () => {
    launchAgentAsStructuredChat(
      { agent: 'claude', worktreeId: 'w1', claudeAccountId: 'acc' },
      () => ({ opened: false })
    )
    expect(arm).toHaveBeenCalledWith({
      worktreeId: 'w1',
      claudeAccountId: 'acc',
      codexAccountId: undefined
    })
    expect(arm.mock.invocationCallOrder[0]).toBeLessThan(
      upstream.launch.mock.invocationCallOrder[0]
    )
  })

  it('stays on the terminal for a hand-picked account when the build cannot arm it', () => {
    vi.stubGlobal('window', { api: { runtime: {} } })
    expect(
      launchesAsStructuredChat({ agent: 'claude', worktreeId: 'w1', claudeAccountId: 'acc' })
    ).toBe(false)
    expect(launchesAsStructuredChat({ agent: 'claude', worktreeId: 'w1' })).toBe(true)
  })

  it('opens a terminal with Experimental > Chat UI off, whatever Open agents as says', () => {
    upstream.settings = { experimentalNativeChat: false }
    expect(launchesAsStructuredChat({ agent: 'claude', worktreeId: 'w1' })).toBe(false)
    upstream.settings = {}
    expect(launchesAsStructuredChat({ agent: 'claude', worktreeId: 'w1' })).toBe(false)
  })
})
