import { describe, expect, it } from 'vitest'
import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { WebSessionTabsSyncState } from '../state'
import { applyWebSessionTabsSnapshotWithContext } from './apply-snapshot'

const WT = 'repo1::/tmp/demo'

function snapshotWithChat(sessionId: string): RuntimeMobileSessionTabsResult {
  return {
    worktree: WT,
    publicationEpoch: 'chats-1',
    snapshotVersion: 1,
    activeGroupId: null,
    activeTabId: null,
    activeTabType: null,
    tabs: [
      {
        type: 'agent-session',
        id: `chat-${sessionId}`,
        title: 'Claude',
        sessionId,
        agent: 'claude',
        appendToGroup: true,
        isActive: false
      }
    ]
  } as RuntimeMobileSessionTabsResult
}

function emptyState(): WebSessionTabsSyncState {
  return {
    unifiedTabsByWorktree: {},
    groupsByWorktree: {},
    activeGroupIdByWorktree: {},
    layoutByWorktree: {}
  } as unknown as WebSessionTabsSyncState
}

describe('applyWebSessionTabsSnapshotWithContext (chat scope)', () => {
  it('opens a tab for a host chat this window does not show, in a new group when there is none', () => {
    const patch = applyWebSessionTabsSnapshotWithContext(
      emptyState(),
      snapshotWithChat('s1'),
      'local',
      1000,
      undefined,
      { contentScope: 'agent-session' }
    )

    const tabs = patch.unifiedTabsByWorktree?.[WT] ?? []
    expect(tabs).toHaveLength(1)
    expect(tabs[0]).toMatchObject({
      id: 'structured-agent-session-s1',
      entityId: 's1',
      contentType: 'agent-session',
      agentSessionAgent: 'claude',
      label: 'Claude'
    })
    const group = patch.groupsByWorktree?.[WT]?.[0]
    expect(group?.tabOrder).toEqual(['structured-agent-session-s1'])
    expect(patch.layoutByWorktree?.[WT]).toEqual({ type: 'leaf', groupId: group?.id })
  })

  it('leaves the state alone when the chat is already shown, or outside the chat scope', () => {
    const first = applyWebSessionTabsSnapshotWithContext(
      emptyState(),
      snapshotWithChat('s1'),
      'local',
      1000,
      undefined,
      { contentScope: 'agent-session' }
    )
    const shown = { ...emptyState(), ...first } as WebSessionTabsSyncState
    expect(
      applyWebSessionTabsSnapshotWithContext(
        shown,
        snapshotWithChat('s1'),
        'local',
        2000,
        undefined,
        {
          contentScope: 'agent-session'
        }
      )
    ).toBe(shown)
    const state = emptyState()
    expect(applyWebSessionTabsSnapshotWithContext(state, snapshotWithChat('s1'), 'local')).toBe(
      state
    )
  })
})
