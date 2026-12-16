import { describe, expect, it, vi } from 'vitest'
import { agentHookServer } from '../../../agent-hooks/server'
import { TERMINAL_CLAUDE_AGENT_VIEW_METHODS } from './terminal-claude-agent-view-method'

const method = (name: string) => {
  const found = TERMINAL_CLAUDE_AGENT_VIEW_METHODS.find((entry) => entry.name === name)
  if (!found) {
    throw new Error(`missing ${name}`)
  }
  return found as unknown as {
    handler: (params: unknown, ctx: unknown, emit?: (event: unknown) => void) => Promise<unknown>
  }
}

const params = {
  terminal: 'term_1',
  sessionId: 's1',
  client: { id: 'c1', type: 'desktop' }
}

function ctx(runtime: object, extra: object = {}) {
  return { runtime, signal: new AbortController().signal, ...extra }
}

describe('terminal.viewClaudeAgent', () => {
  it('is unavailable when the terminal has no live pane', async () => {
    const runtime = {
      resolveLiveLeafForHandle: () => null,
      getLiveTerminalPaneKey: () => null
    }
    await expect(method('terminal.viewClaudeAgent').handler(params, ctx(runtime))).resolves.toEqual(
      {
        view: { status: 'unavailable' }
      }
    )
  })

  it('is unsupported when the pane shows no Claude of that session, and types nothing', async () => {
    const sendTerminal = vi.fn()
    vi.spyOn(agentHookServer, 'getStatusSnapshotForPane').mockReturnValue([])
    const view = vi.spyOn(agentHookServer.claudeAgentViews, 'view').mockResolvedValue({
      status: 'shown'
    } as never)
    const runtime = {
      resolveLiveLeafForHandle: () => ({ ptyId: 'pty-1' }),
      getLiveTerminalPaneKey: () => 'tab:leaf',
      sendTerminal
    }
    await expect(method('terminal.viewClaudeAgent').handler(params, ctx(runtime))).resolves.toEqual(
      {
        view: { status: 'unsupported' }
      }
    )
    expect(sendTerminal).not.toHaveBeenCalled()
    expect(view).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})

describe('terminal.subscribeClaudeAgentViews', () => {
  it('streams the registry’s snapshots until the caller aborts, then stops listening', async () => {
    const controller = new AbortController()
    const events: unknown[] = []
    const dispose = vi.fn()
    const subscribe = vi
      .spyOn(agentHookServer.claudeAgentViews, 'subscribe')
      .mockImplementation((listener) => {
        listener([])
        return dispose
      })
    const done = method('terminal.subscribeClaudeAgentViews').handler(
      null,
      { signal: controller.signal, runtime: { registerSubscriptionCleanup: vi.fn() } },
      (event) => events.push(event)
    )
    await Promise.resolve()
    expect(events).toEqual([[]])
    expect(dispose).not.toHaveBeenCalled()
    controller.abort()
    await done
    expect(dispose).toHaveBeenCalledTimes(1)
    subscribe.mockRestore()
  })
})

describe('terminal.unsubscribeClaudeAgentViews', () => {
  it('releases a paired host stream by the request id that opened it, without an abort signal', async () => {
    const cleanups = new Map<string, () => void>()
    const runtime = {
      registerSubscriptionCleanup: (id: string, cleanup: () => void) => cleanups.set(id, cleanup),
      cleanupSubscription: (id: string) => cleanups.get(id)?.(),
      cleanupSubscriptionsByPrefix: vi.fn()
    }
    const dispose = vi.fn()
    const subscribe = vi
      .spyOn(agentHookServer.claudeAgentViews, 'subscribe')
      .mockImplementation(() => dispose)
    const done = method('terminal.subscribeClaudeAgentViews').handler(
      null,
      { runtime, connectionId: 'c1', requestId: 'r1' },
      () => {}
    )
    await Promise.resolve()
    expect(dispose).not.toHaveBeenCalled()
    await method('terminal.unsubscribeClaudeAgentViews').handler(
      { subscriptionId: 'r1' },
      { runtime, connectionId: 'c1' }
    )
    await done
    expect(dispose).toHaveBeenCalledTimes(1)
    subscribe.mockRestore()
  })
})
