import { describe, expect, it } from 'vitest'
import { toRemoteRuntimePtyId } from '@/runtime/runtime-terminal-stream'
import type { AppState } from '@/store/types'
import type { Tab } from '../../../../shared/tab-types'
import { teamTabIdsToShowAsChat, type TeamChatViewRef } from './team-chat-view-mode'
import { agentStatusesFrom } from '../../store/slices/agent-statuses-by-pane-key'

const LEAF = '7f3c1e2a-4b5d-4c6e-8f90-a1b2c3d4e5f6'

const unified = (id: string, extra: Partial<Tab> = {}): Tab =>
  ({ id: `u-${id}`, entityId: id, contentType: 'terminal', worktreeId: 'wt', ...extra }) as Tab

type ChatSettings = { experimentalNativeChat?: boolean; openAgentTabsInChatByDefault?: boolean }

function stateOf(
  tabs: Tab[],
  extra: { settings?: ChatSettings } & Omit<Partial<AppState>, 'settings'> = {}
): AppState {
  const { settings, ...rest } = extra
  return {
    settings: { experimentalNativeChat: true, openAgentTabsInChatByDefault: true, ...settings },
    unifiedTabsByWorktree: { wt: tabs },
    tabsByWorktree: { wt: tabs.map((tab) => ({ id: tab.entityId, launchAgent: 'claude' })) },
    ptyIdsByTabId: {},
    terminalLayoutsByTabId: {},
    agentStatusByPaneKey: agentStatusesFrom({}),
    repos: [],
    worktreesByRepo: {},
    ...rest
  } as unknown as AppState
}

const local = (tabId: string, agentType: string | null = 'claude'): TeamChatViewRef => ({
  paneKey: `${tabId}:${LEAF}`,
  terminalHandle: null,
  worktreeId: 'wt',
  host: { kind: 'local' },
  agentType
})

describe('teamTabIdsToShowAsChat', () => {
  it('switches the lead and members already open as terminals', () => {
    const state = stateOf([unified('lead'), unified('member'), unified('other')])

    expect(teamTabIdsToShowAsChat(state, [local('lead'), local('member')])).toEqual([
      'u-lead',
      'u-member'
    ])
  })

  it('switches nothing unless Default view is Chat', () => {
    const tabs = [unified('lead')]

    expect(
      teamTabIdsToShowAsChat(stateOf(tabs, { settings: { openAgentTabsInChatByDefault: false } }), [
        local('lead')
      ])
    ).toEqual([])
    expect(
      teamTabIdsToShowAsChat(stateOf(tabs, { settings: { experimentalNativeChat: false } }), [
        local('lead')
      ])
    ).toEqual([])
  })

  it('never overrides a tab the user toggled back to terminal', () => {
    const state = stateOf([unified('lead', { keepTerminalView: true }), unified('member')])

    expect(teamTabIdsToShowAsChat(state, [local('lead'), local('member')])).toEqual(['u-member'])
  })

  it('skips tabs already in chat or already switched once', () => {
    const state = stateOf([unified('lead', { viewMode: 'chat' }), unified('member')])

    expect(
      teamTabIdsToShowAsChat(state, [local('lead'), local('member')], new Set(['u-member']))
    ).toEqual([])
  })

  it('leaves a pane whose agent chat cannot render', () => {
    const state = stateOf([unified('lead')], {
      tabsByWorktree: { wt: [{ id: 'lead' }] } as unknown as AppState['tabsByWorktree']
    })

    expect(teamTabIdsToShowAsChat(state, [local('lead', 'gemini')])).toEqual([])
    expect(teamTabIdsToShowAsChat(state, [local('lead', null)])).toEqual([])
  })

  it("finds a paired host's member by its handle, not its host pane key", () => {
    const state = stateOf([unified('mirror')], {
      terminalLayoutsByTabId: {
        mirror: {
          ptyIdsByLeafId: { leaf: toRemoteRuntimePtyId('term_squire', 'env-mini') },
          activeLeafId: 'leaf'
        }
      } as unknown as AppState['terminalLayoutsByTabId']
    })
    const remote: TeamChatViewRef = {
      paneKey: `host-tab:${LEAF}`,
      terminalHandle: 'term_squire',
      worktreeId: 'host-wt',
      host: { kind: 'remote', name: 'mini', environmentId: 'env-mini', reachable: true },
      agentType: 'claude'
    }

    expect(teamTabIdsToShowAsChat(state, [remote])).toEqual(['u-mirror'])
  })
})
