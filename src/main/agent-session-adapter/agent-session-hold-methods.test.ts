import { describe, expect, it } from 'vitest'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { agentSessionRpcMethods } from './agent-session-rpc-methods'
import { statusFeedHarness } from './__tests__/status-feed-harness'

function holdHarness() {
  const h = statusFeedHarness()
  const methods = agentSessionRpcMethods(h.registry, h.tabs)
  const call = (name: string, params: Record<string, unknown>) => {
    const method = methods.find((candidate) => candidate.name === name) as RpcAnyMethod | undefined
    if (!method) {
      throw new Error(`Unknown method: ${name}`)
    }
    return method.handler(method.params!.parse(params), {} as RpcContext, () => {})
  }
  return { ...h, call }
}

describe('agentSession.hold and agentSession.release', () => {
  it("answers the window's hold and release for a chat this host holds, as upstream's no-ops do", async () => {
    const h = holdHarness()
    h.open('chat-0001')

    await expect(
      h.call('agentSession.hold', { sessionId: 'chat-0001', holderId: 'surface-1' })
    ).resolves.toEqual({ held: true })
    await expect(
      h.call('agentSession.release', { sessionId: 'chat-0001', holderId: 'surface-1' })
    ).resolves.toEqual({ released: true })
  })

  it('refuses to hold a chat this host does not know, and still releases it', async () => {
    const h = holdHarness()

    await expect(
      h.call('agentSession.hold', { sessionId: 'chat-0404', holderId: 'surface-1' })
    ).rejects.toThrow()
    await expect(
      h.call('agentSession.release', { sessionId: 'chat-0404', holderId: 'surface-1' })
    ).resolves.toEqual({ released: true })
  })
})
