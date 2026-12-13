import { beforeEach, describe, expect, it, vi } from 'vitest'

const route = vi.hoisted(() => ({
  structured: vi.fn<() => boolean>(),
  launch: vi.fn()
}))
vi.mock('@/lib/launch-agent-structured-route', () => ({
  launchesAsStructuredChat: route.structured,
  launchAgentAsStructuredChat: route.launch
}))
const createTab = vi.hoisted(() => vi.fn())
vi.mock('@/store', () => ({
  useAppStore: { getState: () => ({ createTab, settings: {}, repos: [], allWorktrees: () => [] }) }
}))

import { launchAgentInNewTab } from './launch-agent-in-new-tab'

describe('launchAgentInNewTab structured route', () => {
  beforeEach(() => {
    route.structured.mockReset()
    route.launch.mockReset()
    createTab.mockReset()
  })

  it('opens a structured chat through upstream and creates no terminal tab', () => {
    route.structured.mockReturnValue(true)
    route.launch.mockReturnValue({
      surface: { kind: 'host-published' },
      pasteDraftAfterLaunch: false
    })
    const result = launchAgentInNewTab({
      agent: 'claude',
      worktreeId: 'wt',
      claudeAccountId: 'acc'
    })
    expect(route.launch).toHaveBeenCalledWith(
      expect.objectContaining({ agent: 'claude', claudeAccountId: 'acc' }),
      expect.any(Function)
    )
    expect(createTab).not.toHaveBeenCalled()
    expect(result).toEqual({ tabId: null, pasteDraftAfterLaunch: false })
  })

  it('returns null when the structured launch is refused', () => {
    route.structured.mockReturnValue(true)
    route.launch.mockReturnValue({ refused: { delivered: false, failureNotified: true } })
    expect(launchAgentInNewTab({ agent: 'claude', worktreeId: 'wt' })).toBeNull()
  })
})
