import { beforeEach, describe, expect, it, vi } from 'vitest'

const toastMocks = vi.hoisted(() => ({ info: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMocks }))

import { noticeNativeChatExit, resetNativeChatExitNoticesForTests } from './native-chat-exit-notice'

describe('noticeNativeChatExit', () => {
  beforeEach(() => {
    toastMocks.info.mockClear()
    resetNativeChatExitNoticesForTests()
  })

  it('says why once per tab, however often Orca leaves its chat', () => {
    noticeNativeChatExit('tab-1', 'no-chat-agent')
    noticeNativeChatExit('tab-1', 'no-chat-agent')
    noticeNativeChatExit('tab-1', 'agent-exited')

    expect(toastMocks.info).toHaveBeenCalledTimes(1)
    expect(toastMocks.info).toHaveBeenCalledWith(
      'This pane runs no agent the chat can show, so the tab shows its terminal.'
    )
  })

  it('names an agent exit, and tells each tab on its own', () => {
    noticeNativeChatExit('tab-1', 'agent-exited')
    noticeNativeChatExit('tab-2', 'no-chat-agent')

    expect(toastMocks.info.mock.calls).toEqual([
      ['The agent exited, so this tab shows its terminal.'],
      ['This pane runs no agent the chat can show, so the tab shows its terminal.']
    ])
  })
})
