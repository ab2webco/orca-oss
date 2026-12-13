import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  getDispatchHandler,
  handleMock,
  notificationCtorMock,
  resetNotificationDispatchMocks
} from './notifications-test-harness'

vi.mock('electron', async () =>
  (await import('./notifications-test-harness')).createElectronModuleMock()
)
vi.mock('./notification-authorization-status', async () =>
  (await import('./notifications-test-harness')).createNotificationAuthorizationModuleMock()
)
vi.mock('./ui', async () =>
  (await import('./notifications-test-harness')).createTrustedUIRendererModuleMock()
)
vi.mock('../tray/system-tray', async () =>
  (await import('./notifications-test-harness')).createSystemTrayModuleMock()
)

import { registerNotificationHandlers } from './notifications'

type Handler = (event: unknown, ...args: unknown[]) => unknown

function handler(channel: string): Handler {
  const call = handleMock.mock.calls.find((entry) => (entry as unknown[])[0] === channel) as
    | unknown[]
    | undefined
  return call?.[1] as Handler
}

const PANE_A = 'tab-1:11111111-1111-4111-8111-111111111111'
const PANE_B = 'tab-2:22222222-2222-4222-8222-222222222222'

describe('notifications retired by pane and by settled chat prompts', () => {
  // Closes in the order the notifications were shown.
  const closes: ReturnType<typeof vi.fn>[] = []
  const dismissMobileNotification = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    resetNotificationDispatchMocks()
    closes.length = 0
    dismissMobileNotification.mockReset()
    // Each notification gets its own close, so a test can tell which ones closed.
    notificationCtorMock.mockImplementation(function () {
      const close = vi.fn()
      closes.push(close)
      return { show: vi.fn(), close, on: vi.fn(), once: vi.fn(), removeListener: vi.fn() }
    } as never)
    registerNotificationHandlers(
      {
        getSettings: () => ({
          notifications: { enabled: true, agentTaskComplete: true, terminalBell: true }
        })
      } as never,
      { dismissMobileNotification, dispatchMobileNotification: vi.fn() } as never
    )
  })

  async function show(id: string, extra: Record<string, unknown>): Promise<void> {
    const result = await getDispatchHandler()(
      {},
      { source: 'agent-task-complete', notificationId: id, terminalTitle: id, ...extra }
    )
    expect(result).toEqual({ delivered: true })
  }

  it('closes every notification shown for the panes named, and only those, phones included', async () => {
    await show('n-a', { worktreeId: 'repo::pane-a', paneKey: PANE_A })
    await show('n-b', { worktreeId: 'repo::pane-b', paneKey: PANE_B })

    const result = handler('notifications:dismiss')({}, [], [PANE_A], [])

    expect(result).toEqual({ dismissed: 1 })
    expect(closes[0]).toHaveBeenCalled()
    expect(closes[1]).not.toHaveBeenCalled()
    expect(dismissMobileNotification).toHaveBeenCalledWith('n-a')
  })

  it("closes a chat's prompt alerts once it has no prompt left open, leaving its other alerts", async () => {
    const origin = (cause: unknown) => ({ scope: {}, sessionId: 'chat-0001', cause })
    await show('n-prompt', {
      worktreeId: 'repo::chat-prompt',
      structuredOrigin: origin({ kind: 'prompt', promptId: 'p1' })
    })
    await show('n-done', {
      worktreeId: 'repo::chat-done',
      structuredOrigin: origin({ kind: 'completion', requestId: 'r1' })
    })

    await handler('notifications:settleStructuredPrompts')({}, {}, 'chat-0001')

    expect(closes[0]).toHaveBeenCalled()
    expect(closes[1]).not.toHaveBeenCalled()
    expect(dismissMobileNotification).toHaveBeenCalledWith('n-prompt')
  })
})

describe('a closed structured chat', () => {
  const closes: ReturnType<typeof vi.fn>[] = []
  const dismissMobileNotification = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    resetNotificationDispatchMocks()
    closes.length = 0
    dismissMobileNotification.mockReset()
    notificationCtorMock.mockImplementation(function () {
      const close = vi.fn()
      closes.push(close)
      return { show: vi.fn(), close, on: vi.fn(), once: vi.fn(), removeListener: vi.fn() }
    } as never)
    registerNotificationHandlers(
      {
        getSettings: () => ({
          notifications: { enabled: true, agentTaskComplete: true, terminalBell: true }
        })
      } as never,
      { dismissMobileNotification, dispatchMobileNotification: vi.fn() } as never
    )
  })

  async function show(id: string, extra: Record<string, unknown>): Promise<void> {
    // Why await, not .resolves: the handler answers synchronously where the platform need not wait.
    const result = await getDispatchHandler()(
      {},
      { source: 'agent-task-complete', notificationId: id, terminalTitle: id, ...extra }
    )
    expect(result).toEqual({ delivered: true })
  }

  it('closes only the prompt alerts its pane raised, phones included', async () => {
    const origin = (cause: unknown) => ({ scope: {}, sessionId: 'chat-0001', cause })
    await show('n-prompt-a', {
      worktreeId: 'repo::a-prompt',
      paneKey: PANE_A,
      structuredOrigin: origin({ kind: 'prompt', promptId: 'p1' })
    })
    await show('n-done-a', {
      worktreeId: 'repo::a-done',
      paneKey: PANE_A,
      structuredOrigin: origin({ kind: 'completion', requestId: 'r1' })
    })
    await show('n-prompt-b', {
      worktreeId: 'repo::b-prompt',
      paneKey: PANE_B,
      structuredOrigin: origin({ kind: 'prompt', promptId: 'p2' })
    })

    await handler('notifications:structuredChatClosed')({}, PANE_A)

    expect(closes[0]).toHaveBeenCalled()
    expect(closes[1]).not.toHaveBeenCalled()
    expect(closes[2]).not.toHaveBeenCalled()
    expect(dismissMobileNotification.mock.calls).toEqual([['n-prompt-a']])
  })

  it('closes nothing for a missing pane key, not even prompt alerts shown without a pane', async () => {
    await show('n-prompt', {
      worktreeId: 'repo::prompt',
      structuredOrigin: { scope: {}, sessionId: 'chat-0001', cause: { kind: 'prompt' } }
    })
    await handler('notifications:structuredChatClosed')({}, undefined)
    await handler('notifications:structuredChatClosed')({}, '')
    expect(closes[0]).not.toHaveBeenCalled()
  })
})
