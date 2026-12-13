import type { CanUseTool, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it, vi } from 'vitest'
import type {
  AgentSessionStatusEvent,
  AgentSessionStatusSummary
} from '../../shared/agent-session/agent-session-wire'
import type { ClaudeSdkConnection } from '../claude/claude-sdk-connection'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { agentSessionRpcMethods } from './agent-session-rpc-methods'
import { AgentSessionStatusFeed, type ReadClaudeTitle } from './agent-session-status-feed'
import { agentSessionStatusMethod } from './agent-session-status-method'
import { AgentSessionTabInventory } from './agent-session-tab-inventory'
import { ClaudeStructuredSession } from './claude-structured-session'
import { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

function harness(readTitle: ReadClaudeTitle = async () => null) {
  let onMessage: (message: SDKMessage) => void = () => {}
  let canUseTool: CanUseTool | undefined
  const connection = {
    send: vi.fn(),
    sendContent: vi.fn(),
    control: { supportedModels: vi.fn(async () => []), interrupt: vi.fn(async () => undefined) },
    close: vi.fn(async () => ({ kind: 'closed' as const })),
    ended: new Promise(() => {})
  } as unknown as ClaudeSdkConnection
  const registry = new ClaudeStructuredSessionRegistry(
    (sessionId) =>
      new ClaudeStructuredSession(sessionId, {
        open: async (launch, handlers) => {
          canUseTool = launch.options?.canUseTool
          onMessage = handlers.onMessage
          return connection
        },
        launch: async () => ({ cwd: '/repo/wt', env: {}, pathToClaudeCodeExecutable: 'claude' }),
        now: () => 5
      })
  )
  const tabs = new AgentSessionTabInventory()
  let clock = 100
  const feed = new AgentSessionStatusFeed(readTitle, registry, tabs, () => (clock += 1), 0)
  const events: AgentSessionStatusEvent[] = []
  const open = (sessionId: string) => {
    registry.create(sessionId, { id: 'r1::/repo/wt', path: '/repo/wt', repoId: 'r1' })
    tabs.add({
      tabId: `tab-${sessionId}`,
      sessionId,
      worktreeId: 'r1::/repo/wt',
      worktreePath: '/repo/wt',
      repoId: 'r1',
      agent: 'claude',
      title: 'Claude',
      createdAt: 1
    })
    return registry.get(sessionId)!
  }
  const statuses = () =>
    events.flatMap((event): AgentSessionStatusSummary[] =>
      event.type === 'status' ? [event.session] : []
    )
  return {
    registry,
    tabs,
    feed,
    events,
    open,
    statuses,
    latest: () => statuses().at(-1),
    deliver: (message: unknown) => onMessage(message as SDKMessage),
    canUseTool: () => canUseTool!
  }
}

const send = (id: string, text: string) => ({
  clientMessageId: id,
  text,
  content: [{ type: 'text' as const, text }]
})

const init = { type: 'system', subtype: 'init', session_id: 'claude-1', slash_commands: [] }
const result = { type: 'result', subtype: 'success', is_error: false, duration_ms: 3 }

describe('AgentSessionStatusFeed', () => {
  it("lists each chat in its snapshot, then follows a turn from working to idle with Claude's answer", async () => {
    const h = harness()
    const chat = h.open('chat-1')
    h.feed.subscribe((event) => h.events.push(event))

    expect(h.events[0]).toEqual({
      type: 'snapshot',
      sessions: [
        expect.objectContaining({
          sessionId: 'chat-1',
          workspaceId: 'r1::/repo/wt',
          agent: 'claude',
          status: 'idle',
          latestPrompt: '',
          forkedFrom: null
        })
      ]
    })
    expect(h.events[0]).not.toHaveProperty('sessions.0.conversationName')

    await chat.send(send('m1', 'fix the login bug'))
    expect(h.latest()).toMatchObject({ status: 'working', latestPrompt: 'fix the login bug' })

    h.deliver(init)
    h.deliver({
      type: 'assistant',
      message: { id: 'msg-1', content: [{ type: 'text', text: 'Done.' }] }
    })
    h.deliver(result)
    expect(h.latest()).toMatchObject({ status: 'idle', lastAssistantMessage: 'Done.' })
  })

  it('reads attention while Claude waits on an approval, and working again once it is answered', async () => {
    const h = harness()
    const chat = h.open('chat-2')
    h.feed.subscribe((event) => h.events.push(event))
    await chat.send(send('m1', 'list files'))
    void h.canUseTool()(
      'Bash',
      { command: 'ls' },
      { signal: new AbortController().signal, toolUseID: 'tool-1', requestId: 'request-1' }
    )
    expect(h.latest()).toMatchObject({ status: 'attention' })

    chat.respondToPrompt(
      { itemId: 'claude-prompt:tool-1', kind: 'approval', expectedRevision: 1 },
      { kind: 'option', optionId: 'allow' },
      'person'
    )
    expect(h.latest()).toMatchObject({ status: 'working' })
  })

  it('names the chat with the title Claude saved once a turn ends, for the tab and the feed', async () => {
    const readTitle = vi.fn(async () => 'Fix the login bug')
    const h = harness(readTitle)
    const chat = h.open('chat-3')
    h.feed.subscribe((event) => h.events.push(event))
    await chat.send(send('m1', 'fix it'))
    h.deliver(init)
    h.deliver(result)

    await vi.waitFor(() => expect(h.latest()?.conversationName).toBe('Fix the login bug'))
    expect(readTitle).toHaveBeenCalledWith('claude-1')
    expect(h.tabs.record('chat-3')?.title).toBe('Fix the login bug')
    expect(h.tabs.snapshot('r1::/repo/wt').tabs[0]).toMatchObject({ title: 'Fix the login bug' })
  })

  it('reads the title again shortly after a turn when Claude had not written it yet', async () => {
    const readTitle = vi
      .fn<ReadClaudeTitle>()
      .mockResolvedValueOnce(null)
      .mockResolvedValue('Late title')
    const h = harness(readTitle)
    const chat = h.open('chat-4')
    h.feed.subscribe((event) => h.events.push(event))
    await chat.send(send('m1', 'go'))
    h.deliver(init)
    h.deliver(result)

    await vi.waitFor(() => expect(h.latest()?.conversationName).toBe('Late title'))
    expect(readTitle).toHaveBeenCalledTimes(2)
  })

  it("does not republish a chat whose status did not change when another chat's tab does", () => {
    const h = harness()
    h.open('chat-7')
    h.feed.subscribe((event) => h.events.push(event))
    h.open('chat-8')

    expect(h.statuses().map((status) => status.sessionId)).toEqual(['chat-8'])
  })

  it('tells subscribers a closed chat is gone', async () => {
    const h = harness()
    h.open('chat-5')
    h.feed.subscribe((event) => h.events.push(event))

    h.tabs.remove('chat-5')
    await h.registry.close('chat-5')

    expect(h.events).toContainEqual({ type: 'removed', sessionIds: ['chat-5'] })
    expect(h.feed.summaries()).toEqual([])
  })
})

describe('agentSession.subscribeStatus', () => {
  it("is one of the host's agentSession methods", () => {
    const h = harness()
    const names = agentSessionRpcMethods(h.registry, h.tabs).map((method) => method.name)
    expect(names).toContain('agentSession.subscribeStatus')
  })

  it('streams the snapshot and later statuses until the caller aborts', async () => {
    const h = harness()
    const chat = h.open('chat-6')
    const method = agentSessionStatusMethod(h.feed) as RpcAnyMethod
    const controller = new AbortController()
    const emitted: unknown[] = []

    const streaming = method.handler(
      null,
      { signal: controller.signal } as unknown as RpcContext,
      (event: unknown) => emitted.push(event)
    )
    await chat.send(send('m1', 'hello'))
    controller.abort()
    await streaming
    await chat.send(send('m2', 'after abort'))

    expect(emitted[0]).toMatchObject({ type: 'snapshot', sessions: [{ sessionId: 'chat-6' }] })
    expect(emitted).toContainEqual(
      expect.objectContaining({
        type: 'status',
        session: expect.objectContaining({ latestPrompt: 'hello' })
      })
    )
    expect(JSON.stringify(emitted)).not.toContain('after abort')
  })
})
