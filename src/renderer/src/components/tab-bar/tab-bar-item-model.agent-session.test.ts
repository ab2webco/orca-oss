import { describe, expect, it } from 'vitest'
import type { Tab } from '../../../../shared/tab-types'
import { buildOrderedTabItems, findActiveVisibleTabId } from './tab-bar-item-model'

const chat = {
  id: 'tab-chat',
  entityId: 'session-1',
  groupId: 'g1',
  worktreeId: 'wt',
  contentType: 'agent-session',
  label: 'Fix the build',
  isPinned: false
} as unknown as Tab

describe('tab bar item model, structured chat tabs', () => {
  it('lists a structured chat tab as its own item and marks it active', () => {
    const items = buildOrderedTabItems({
      terminalIds: [],
      editorFileIds: [],
      browserTabIds: [],
      simulatorTabIds: [chat.id],
      terminalMap: new Map(),
      editorMap: new Map(),
      browserMap: new Map(),
      unifiedTabByVisibleId: new Map([[chat.id, chat]])
    })
    expect(items.map((item) => item.type)).toEqual(['agent-session'])
    expect(
      findActiveVisibleTabId(items, { activeTabId: chat.id, activeTabType: 'agent-session' })
    ).toBe(chat.id)
    expect(
      findActiveVisibleTabId(items, { activeTabId: chat.id, activeTabType: 'terminal' })
    ).toBeNull()
  })
})
