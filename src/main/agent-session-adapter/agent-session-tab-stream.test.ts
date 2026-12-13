import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { SESSION_TAB_METHODS } from '../runtime/rpc/methods/session-tabs'
import { agentSessionTabs, type AgentSessionTabRecord } from './agent-session-tab-inventory'

function chat(sessionId: string): AgentSessionTabRecord {
  return {
    tabId: `tab-${sessionId}`,
    sessionId,
    worktreeId: 'r1::/wt',
    worktreePath: '/wt',
    repoId: 'r1',
    agent: 'claude',
    title: 'Claude Chat',
    createdAt: 1
  }
}

const terminalSnapshot = {
  worktree: 'r1::/wt',
  publicationEpoch: 'renderer-1',
  snapshotVersion: 7,
  activeGroupId: null,
  activeTabId: 'term-1',
  activeTabType: 'terminal',
  tabs: [{ type: 'terminal', id: 'term-1', title: 'zsh', isActive: true }]
}

function fakeRuntime() {
  const cleanups = new Map<string, () => void>()
  return {
    cleanups,
    registerSubscriptionCleanup: vi.fn((id: string, cleanup: () => void) => {
      cleanups.set(id, cleanup)
    }),
    cleanupSubscription: vi.fn((id: string) => {
      const cleanup = cleanups.get(id)
      cleanups.delete(id)
      cleanup?.()
    }),
    listAllMobileSessionTabs: vi.fn(async () => [terminalSnapshot]),
    onMobileSessionTabsChanged: vi.fn(() => () => {})
  }
}

function method(name: string): RpcAnyMethod {
  return SESSION_TAB_METHODS.find((candidate) => candidate.name === name)!
}

async function call(name: string, params: unknown, context: Partial<RpcContext>) {
  const target = method(name)
  const parsed = target.params ? target.params.parse(params ?? {}) : undefined
  const events: { type: string; [key: string]: unknown }[] = []
  const result = await target.handler(parsed, context as RpcContext, (event: unknown) =>
    events.push(event as { type: string })
  )
  return { result, events }
}

afterEach(() => {
  for (const record of agentSessionTabs.saved()) {
    agentSessionTabs.remove(record.sessionId)
  }
})

describe('session.tabs for upstream chat sync', () => {
  it("answers the window's listAll with the chat tabs this host owns", async () => {
    agentSessionTabs.add(chat('s1'))
    const runtime = fakeRuntime()
    const { result } = await call('session.tabs.listAll', {}, { runtime } as never)

    expect(runtime.listAllMobileSessionTabs).not.toHaveBeenCalled()
    expect((result as { snapshots: { tabs: { sessionId?: string }[] }[] }).snapshots).toEqual([
      expect.objectContaining({
        worktree: 'r1::/wt',
        tabs: [expect.objectContaining({ type: 'agent-session', sessionId: 's1' })]
      })
    ])
  })

  it('keeps the terminal inventory for phones and paired runtimes', async () => {
    agentSessionTabs.add(chat('s1'))
    const runtime = fakeRuntime()
    const { result } = await call('session.tabs.listAll', {}, {
      runtime,
      clientKind: 'mobile'
    } as never)

    expect(runtime.listAllMobileSessionTabs).toHaveBeenCalled()
    expect(JSON.stringify(result)).not.toContain('agent-session')
  })

  it('streams the agent-sessions scope: chats first, then each changed worktree, then end', async () => {
    agentSessionTabs.add(chat('s1'))
    const runtime = fakeRuntime()
    const controller = new AbortController()
    const { events } = await call('session.tabs.subscribeAll', { scope: 'agent-sessions' }, {
      runtime,
      requestId: 'sub-1',
      signal: controller.signal
    } as never)
    agentSessionTabs.add(chat('s2'))
    controller.abort()
    agentSessionTabs.remove('s1')

    expect(runtime.listAllMobileSessionTabs).not.toHaveBeenCalled()
    expect(events.map((event) => event.type)).toEqual(['snapshots', 'updated', 'end'])
    expect(events[1]).toMatchObject({
      worktree: 'r1::/wt',
      tabs: [{ sessionId: 's1' }, { sessionId: 's2' }]
    })
  })

  it('still streams the full inventory when no scope is asked', async () => {
    const runtime = fakeRuntime()
    const { events } = await call('session.tabs.subscribeAll', null, {
      runtime,
      clientKind: 'runtime'
    } as never)

    expect(runtime.listAllMobileSessionTabs).toHaveBeenCalled()
    expect(events[0]).toMatchObject({ type: 'snapshots', snapshots: [terminalSnapshot] })
  })
})
