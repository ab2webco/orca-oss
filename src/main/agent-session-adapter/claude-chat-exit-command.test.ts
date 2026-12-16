import { describe, expect, it, vi } from 'vitest'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { agentSessionRpcMethods } from './agent-session-rpc-methods'
import type { AgentSessionTabInventory, AgentSessionTabRecord } from './agent-session-tab-inventory'
import { endClaudeChatFromExitCommand, isClaudeChatExitCommand } from './claude-chat-exit-command'
import type { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

vi.mock('electron', () => ({ BrowserWindow: { getAllWindows: () => [] } }))

const FINGERPRINT = 'a'.repeat(64)

function savedRecord(agent: 'claude' | 'codex'): AgentSessionTabRecord {
  return {
    tabId: 'chat-chat-0001',
    sessionId: 'chat-0001',
    worktreeId: 'wt-1',
    worktreePath: '/repo/wt',
    repoId: 'r1',
    agent,
    title: 'Chat',
    createdAt: 1,
    providerSessionId: 'p1'
  }
}

function harness(opts: { live?: boolean; record?: AgentSessionTabRecord }) {
  const order: string[] = []
  const send = vi.fn(async () => ({}))
  const live = opts.live ? { send, store: { submission: () => undefined } } : undefined
  const registry = {
    get: () => live,
    worktreeOf: () => (live ? { id: 'wt-live', path: '/repo/wt', repoId: 'r1' } : undefined)
  } as unknown as ClaudeStructuredSessionRegistry
  const tabs = { record: () => opts.record } as unknown as AgentSessionTabInventory
  const exit = {
    closeSession: vi.fn(async () => {
      order.push('host')
    }),
    closeTab: vi.fn(() => {
      order.push('tab')
    })
  }
  const method = agentSessionRpcMethods(registry, tabs, exit).find(
    (candidate) => candidate.name === 'agentSession.send'
  ) as RpcAnyMethod
  const sendText = (value: string) =>
    method.handler(
      method.params!.parse({
        envelope: {
          sessionId: 'chat-0001',
          clientOperationId: 'm1',
          expectedRuntimeFence: 1,
          payloadFingerprint: FINGERPRINT
        },
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: value }] }
      }),
      {} as RpcContext,
      () => {}
    )
  return { exit, order, send, sendText }
}

describe('/exit in a structured Claude chat', () => {
  it('reads only a lone /exit or /quit text block as the command', () => {
    expect(isClaudeChatExitCommand([{ type: 'text', text: '/exit' }])).toBe(true)
    expect(isClaudeChatExitCommand([{ type: 'text', text: ' /Quit \n' }])).toBe(true)
    expect(isClaudeChatExitCommand([{ type: 'text', text: '/exit now' }])).toBe(false)
    expect(isClaudeChatExitCommand([{ type: 'image' }])).toBe(false)
    expect(
      isClaudeChatExitCommand([
        { type: 'text', text: '/exit' },
        { type: 'text', text: '/exit' }
      ])
    ).toBe(false)
  })

  it('ends a live chat on the host, then closes its tab, without sending it to Claude', async () => {
    const h = harness({ live: true })

    const result = await h.sendText('/exit')

    expect(result).toMatchObject({ ok: false, refusal: { message: 'This chat ended.' } })
    expect(h.order).toEqual(['host', 'tab'])
    expect(h.exit.closeSession).toHaveBeenCalledWith('chat-0001')
    expect(h.exit.closeTab).toHaveBeenCalledWith('chat-0001', 'wt-live')
    expect(h.send).not.toHaveBeenCalled()
  })

  it('ends a chat restored by a restart from its saved record before it has a live session', async () => {
    const h = harness({ record: savedRecord('claude') })

    await h.sendText('/exit')

    expect(h.exit.closeTab).toHaveBeenCalledWith('chat-0001', 'wt-1')
  })

  it('leaves Codex chats, unknown chats and other text alone', async () => {
    const codex = harness({ record: savedRecord('codex') })
    const unknown = harness({})
    const other = harness({ live: true })

    await codex.sendText('/exit')
    await unknown.sendText('/exit')
    await other.sendText('/exit please')

    expect(codex.exit.closeSession).not.toHaveBeenCalled()
    expect(unknown.exit.closeSession).not.toHaveBeenCalled()
    expect(other.exit.closeSession).not.toHaveBeenCalled()
    expect(other.send).toHaveBeenCalled()
  })

  it('closes the host session before the tab, so a re-read cannot reopen it', async () => {
    const order: string[] = []
    let finishHost: () => void = () => {}
    const ending = endClaudeChatFromExitCommand('chat-0001', 'wt-1', {
      closeSession: () =>
        new Promise<void>((resolve) => {
          finishHost = () => {
            order.push('host')
            resolve()
          }
        }),
      closeTab: () => order.push('tab')
    })
    expect(order).toEqual([])
    finishHost()
    await ending
    expect(order).toEqual(['host', 'tab'])
  })
})
