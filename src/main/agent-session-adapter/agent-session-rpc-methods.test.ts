import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it, vi } from 'vitest'
import type {
  ClaudeSdkConnection,
  ClaudeSdkConnectionLaunch
} from '../claude/claude-sdk-connection'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { agentSessionRpcMethods } from './agent-session-rpc-methods'
import { claudeSendContent } from './claude-send-content'
import { ClaudeStructuredSession } from './claude-structured-session'
import { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

const FINGERPRINT = 'a'.repeat(64)

function harness() {
  const sent: unknown[] = []
  let onMessage: (message: SDKMessage) => void = () => {}
  let launched: ClaudeSdkConnectionLaunch | null = null
  const registry = new ClaudeStructuredSessionRegistry(
    (sessionId) =>
      new ClaudeStructuredSession(sessionId, {
        launch: async () => ({ cwd: '/w', env: {}, pathToClaudeCodeExecutable: 'claude' }),
        open: async (launch, handlers) => {
          launched = launch
          onMessage = handlers.onMessage
          return {
            send: vi.fn(),
            sendContent: (content: unknown) => sent.push(content),
            control: { interrupt: vi.fn(async () => undefined) },
            close: vi.fn(async () => ({ kind: 'closed' as const })),
            ended: new Promise(() => {})
          } as unknown as ClaudeSdkConnection
        },
        now: () => 9
      })
  )
  const methods = new Map(agentSessionRpcMethods(registry).map((method) => [method.name, method]))
  const runtime = {
    showManagedWorktree: vi.fn(async () => ({
      path: '/repo/wt',
      repoId: 'r1',
      claudeAccountId: null
    }))
  }
  const ctx = { runtime } as unknown as RpcContext
  const call = async (name: string, params: unknown) => {
    const method = methods.get(name) as RpcAnyMethod
    const parsed = method.params ? method.params.parse(params) : params
    return method.handler(parsed, ctx, () => {})
  }
  return {
    methods,
    call,
    ctx,
    sent,
    canUseTool: () => launched!.options!.canUseTool!,
    deliver: (message: unknown) => onMessage(message as SDKMessage)
  }
}

const envelope = (sessionId: string, operation: string, fence: number | null) => ({
  sessionId,
  clientOperationId: operation,
  expectedRuntimeFence: fence,
  payloadFingerprint: FINGERPRINT
})

const text = (value: string) => ({
  kind: 'message',
  role: 'user',
  blocks: [{ type: 'text', text: value }]
})

describe('agentSession RPC methods', () => {
  it('creates a Claude chat with its first message and replays a repeated create', async () => {
    const h = harness()
    const params = {
      envelope: envelope('chat-0001', 'op-1', null),
      worktree: 'id:r1::/repo/wt',
      agent: 'claude',
      firstMessage: { clientMessageId: 'm1', body: text('hi') }
    }

    const created = (await h.call('agentSession.create', params)) as {
      ok: true
      replayed: boolean
      value: { firstMessage?: unknown }
    }
    const again = (await h.call('agentSession.create', params)) as { ok: true; replayed: boolean }

    expect(created).toMatchObject({
      ok: true,
      replayed: false,
      fence: 1,
      value: { sessionId: 'chat-0001' }
    })
    expect(created.value.firstMessage).toMatchObject({
      clientMessageId: 'm1',
      dispatchState: 'accepted'
    })
    expect(h.sent).toEqual([[{ type: 'text', text: 'hi' }]])
    expect(again.replayed).toBe(true)
  })

  it('settles a tool approval once, at the revision the person saw', async () => {
    const h = harness()
    await h.call('agentSession.create', {
      envelope: envelope('chat-0001', 'op-1', null),
      worktree: 'id:r1::/repo/wt',
      agent: 'claude',
      firstMessage: { clientMessageId: 'm1', body: text('list files') }
    })
    const asked = h.canUseTool()(
      'Bash',
      { command: 'ls' },
      {
        signal: new AbortController().signal,
        toolUseID: 'tool-1',
        requestId: 'request-1'
      }
    )
    const respond = (operation: string, expectedRevision: number) =>
      h.call('agentSession.respondToApproval', {
        envelope: envelope('chat-0001', operation, 1),
        itemId: 'claude-prompt:tool-1',
        expectedRevision,
        optionId: 'allow'
      })

    expect(await respond('op-2', 7)).toMatchObject({
      ok: false,
      refusal: { code: 'agent_session_item_revision_stale' }
    })
    expect(await respond('op-3', 1)).toMatchObject({
      ok: true,
      value: {
        itemId: 'claude-prompt:tool-1',
        revision: 2,
        resolution: { state: 'resolved', selectedOptionId: 'allow' }
      }
    })
    expect(await asked).toEqual({
      behavior: 'allow',
      updatedInput: { command: 'ls' },
      toolUseID: 'tool-1'
    })
    expect(await respond('op-4', 2)).toMatchObject({
      ok: false,
      refusal: { code: 'agent_session_already_resolved' }
    })
  })

  it("answers Claude's question, also from a client that packs the answer into an option id", async () => {
    const h = harness()
    await h.call('agentSession.create', {
      envelope: envelope('chat-0001', 'op-1', null),
      worktree: 'id:r1::/repo/wt',
      agent: 'claude',
      firstMessage: { clientMessageId: 'm1', body: text('pick a database') }
    })
    const asked = h.canUseTool()(
      'AskUserQuestion',
      { questions: [{ question: 'Which database?', options: [{ label: 'Postgres' }] }] },
      { signal: new AbortController().signal, toolUseID: 'tool-1', requestId: 'request-1' }
    )

    const answered = await h.call('agentSession.respondToQuestion', {
      envelope: envelope('chat-0001', 'op-2', 1),
      itemId: 'claude-prompt:tool-1',
      expectedRevision: 1,
      optionId: 'q1:choice-1'
    })

    expect(answered).toMatchObject({
      ok: true,
      value: { revision: 2, resolution: { state: 'resolved' } }
    })
    expect(await asked).toMatchObject({
      behavior: 'allow',
      updatedInput: { answers: { 'Which database?': 'Postgres' } }
    })
  })

  it('refuses another agent and reopening a provider conversation', async () => {
    const h = harness()

    await expect(
      h.call('agentSession.create', {
        envelope: envelope('chat-0002', 'op', null),
        worktree: 'id:x',
        agent: 'gemini'
      })
    ).resolves.toMatchObject({
      ok: false,
      refusal: { code: 'structured_agent_session_unsupported' }
    })
    await expect(
      h.call('agentSession.send', { envelope: envelope('nope-0000', 'op', 1), body: text('x') })
    ).resolves.toMatchObject({
      ok: false
    })
  })

  it('sends, reads history and the command catalog, and cancels', async () => {
    const h = harness()
    await h.call('agentSession.create', {
      envelope: envelope('chat-0003', 'op-1', null),
      worktree: 'id:x',
      agent: 'claude'
    })
    expect(await h.call('agentSession.commands', { sessionId: 'chat-0003' })).toEqual({
      commandsPending: true
    })

    const sent = await h.call('agentSession.send', {
      envelope: envelope('chat-0003', 'm1', 1),
      body: text('do it')
    })
    h.deliver({ type: 'system', subtype: 'init', session_id: 'c', slash_commands: ['review'] })
    const history = (await h.call('agentSession.history', {
      sessionId: 'chat-0003',
      direction: 'tail'
    })) as {
      page: { items: unknown[]; working: boolean }
    }
    const cancel = await h.call('agentSession.cancel', {
      envelope: envelope('chat-0003', 'op-2', 1)
    })

    expect(sent).toMatchObject({ ok: true, value: { clientMessageId: 'm1' } })
    expect(history.page.items).toHaveLength(2)
    expect(history.page.working).toBe(true)
    expect(await h.call('agentSession.commands', { sessionId: 'chat-0003' })).toEqual({
      commands: [{ name: 'review', kind: 'command', kindUnspecified: true }]
    })
    expect(cancel).toMatchObject({ ok: true, value: { cancelled: true } })
  })

  it('streams a snapshot then batches until the client goes away', async () => {
    const h = harness()
    await h.call('agentSession.create', {
      envelope: envelope('chat-0004', 'op-1', null),
      worktree: 'id:x',
      agent: 'claude'
    })
    const events: { type: string }[] = []
    const abort = new AbortController()
    const method = h.methods.get('agentSession.subscribe') as RpcAnyMethod
    const streaming = method.handler(
      { sessionId: 'chat-0004' },
      { ...h.ctx, signal: abort.signal },
      (event) => events.push(event as { type: string })
    )

    await h.call('agentSession.send', {
      envelope: envelope('chat-0004', 'm1', 1),
      body: text('hi')
    })
    abort.abort()
    await streaming

    expect(events[0].type).toBe('snapshot')
    expect(events.slice(1).every((event) => event.type === 'batch')).toBe(true)
    expect(events.length).toBeGreaterThan(1)
  })
})

describe('claudeSendContent', () => {
  it('sends local images as base64 blocks and other references as text', async () => {
    const read = vi.fn(async () => Buffer.from('png-bytes'))

    const result = await claudeSendContent(
      [
        { type: 'text', text: 'see' },
        { type: 'image-ref', path: '/tmp/shot.PNG', alt: 'shot' },
        { type: 'image-ref', url: 'https://example.invalid/a.png' }
      ],
      read
    )

    expect(result.content).toEqual([
      { type: 'text', text: 'see' },
      {
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/png',
          data: Buffer.from('png-bytes').toString('base64')
        }
      },
      { type: 'text', text: '[image: https://example.invalid/a.png]' }
    ])
    expect(result.text).toBe('see\n[image: shot]\n[image: https://example.invalid/a.png]')
  })
})
