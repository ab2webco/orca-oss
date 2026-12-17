import { describe, expect, it, vi } from 'vitest'
import { closeMobileSessionTabInStore } from './mobile-session-tab-close'

describe('closeMobileSessionTabInStore', () => {
  it('closes a chat tab named by its session id through its unified tab id', () => {
    const closeUnifiedTab = vi.fn((id: string) =>
      id === 'structured-agent-session-s1'
        ? { closedTabId: id, wasLastTab: false, worktreeId: 'wt-1' }
        : null
    )
    const store = {
      unifiedTabsByWorktree: {
        'wt-1': [
          { id: 'structured-agent-session-s1', entityId: 's1', contentType: 'agent-session' }
        ]
      },
      openFiles: [],
      closeFile: vi.fn(),
      closeUnifiedTab
    } as unknown as Parameters<typeof closeMobileSessionTabInStore>[0]

    expect(closeMobileSessionTabInStore(store, 'wt-1', 's1')).toBe(true)
    expect(closeUnifiedTab).toHaveBeenCalledWith('structured-agent-session-s1')
  })
})
