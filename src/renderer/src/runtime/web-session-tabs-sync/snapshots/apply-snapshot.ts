// ORCA-1718 stand-in: upstream's full snapshot projection (terminals, browsers, layout) is not ported;
// our paired-host tabs are mirrored by runtime/web-session-tabs-sync.ts. This applies only the chat
// scope: a host chat this window does not show yet gets its agent-session tab, the way upstream's
// tab-projection names and labels it.
import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { Tab, TabGroup } from '../../../../../shared/tab-types'
import { structuredAgentSessionTabId } from '../../../../../shared/agent-session/view/chat-pane-address'
import { defaultAgentChatLabel } from '../../../../../shared/agent-session/conversation-naming/agent-session-chat-label'
import { createBrowserUuid } from '@/lib/browser-uuid'
import type {
  WebSessionTabsBatchContext,
  WebSessionTabsSnapshotApplyOptions,
  WebSessionTabsSyncState
} from '../state'

type HostChatTab = Extract<
  RuntimeMobileSessionTabsResult['tabs'][number],
  { type: 'agent-session' }
>

export function applyWebSessionTabsSnapshotWithContext(
  state: WebSessionTabsSyncState,
  snapshot: RuntimeMobileSessionTabsResult,
  _environmentId: string,
  now = Date.now(),
  _batchContext?: WebSessionTabsBatchContext,
  options?: WebSessionTabsSnapshotApplyOptions
): WebSessionTabsSyncState | Partial<WebSessionTabsSyncState> {
  if (options?.contentScope !== 'agent-session') {
    return state
  }
  const worktreeId = snapshot.worktree
  const currentTabs = state.unifiedTabsByWorktree[worktreeId] ?? []
  const shownSessions = new Set(
    currentTabs.filter((tab) => tab.contentType === 'agent-session').map((tab) => tab.entityId)
  )
  const missing = snapshot.tabs.filter(
    (tab): tab is HostChatTab => tab.type === 'agent-session' && !shownSessions.has(tab.sessionId)
  )
  if (missing.length === 0) {
    return state
  }
  const groups = state.groupsByWorktree[worktreeId] ?? []
  const activeGroupId = state.activeGroupIdByWorktree[worktreeId]
  const existingGroup = groups.find((group) => group.id === activeGroupId) ?? groups[0]
  const group: TabGroup = existingGroup ?? {
    id: createBrowserUuid(),
    worktreeId,
    activeTabId: null,
    tabOrder: [],
    recentTabIds: []
  }
  const takenIds = new Set(currentTabs.map((tab) => tab.id))
  const added: Tab[] = missing.map((hostTab, index) => {
    const baseId = structuredAgentSessionTabId(hostTab.sessionId)
    let id = baseId
    for (let suffix = 1; takenIds.has(id); suffix++) {
      id = `${baseId}:history-${suffix}`
    }
    takenIds.add(id)
    return {
      id,
      entityId: hostTab.sessionId,
      groupId: group.id,
      worktreeId,
      executionHostId: 'local',
      contentType: 'agent-session',
      agentSessionAgent: hostTab.agent,
      // Wire title can violate its string type; fall back instead of throwing inside a store patch.
      label: hostTab.title?.trim() || defaultAgentChatLabel(hostTab.agent),
      customLabel: null,
      color: hostTab.color ?? null,
      sortOrder: group.tabOrder.length + index,
      createdAt: now + index,
      isPinned: hostTab.isPinned === true
    }
  })
  const nextGroup: TabGroup = {
    ...group,
    tabOrder: [...group.tabOrder, ...added.map((tab) => tab.id)],
    activeTabId: group.activeTabId ?? added[0].id
  }
  return {
    unifiedTabsByWorktree: {
      ...state.unifiedTabsByWorktree,
      [worktreeId]: [...currentTabs, ...added]
    },
    groupsByWorktree: {
      ...state.groupsByWorktree,
      [worktreeId]: existingGroup
        ? groups.map((entry) => (entry.id === group.id ? nextGroup : entry))
        : [nextGroup]
    },
    ...(existingGroup
      ? {}
      : {
          activeGroupIdByWorktree: { ...state.activeGroupIdByWorktree, [worktreeId]: group.id },
          layoutByWorktree: {
            ...state.layoutByWorktree,
            [worktreeId]: { type: 'leaf' as const, groupId: group.id }
          }
        })
  }
}
