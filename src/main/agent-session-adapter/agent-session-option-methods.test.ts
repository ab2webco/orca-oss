import { describe, expect, it, vi } from 'vitest'
import type { ClaudeSdkConnection } from '../claude/claude-sdk-connection'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { agentSessionOptionMethods } from './agent-session-option-methods'
import { ClaudeStructuredSession } from './claude-structured-session'
import { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

function harness() {
  const registry = new ClaudeStructuredSessionRegistry(
    (sessionId) =>
      new ClaudeStructuredSession(sessionId, {
        launch: async () => ({ cwd: '/w', env: {}, pathToClaudeCodeExecutable: 'claude' }),
        open: async () => ({}) as unknown as ClaudeSdkConnection,
        now: () => 9
      })
  )
  const methods = new Map(agentSessionOptionMethods(registry).map((m) => [m.name, m]))
  const call = async (name: string, params: unknown) => {
    const method = methods.get(name) as RpcAnyMethod
    return method.handler(method.params!.parse(params), {} as RpcContext, () => {})
  }
  registry.create('chat-0001', { path: '/repo/wt', repoId: 'r1', claudeAccountId: null })
  return { call, registry }
}

const setOption = (key: string, value: string, sessionId = 'chat-0001') => ({
  envelope: {
    sessionId,
    clientOperationId: `op-${key}`,
    expectedRuntimeFence: 1,
    payloadFingerprint: 'a'.repeat(64)
  },
  key,
  value
})

describe('agentSession option methods', () => {
  it('takes a model pick and answers with every next-turn value', async () => {
    const h = harness()
    await h.call('agentSession.setOption', setOption('effort', 'low'))
    const result = await h.call('agentSession.setOption', setOption('model', 'claude-opus-5-5'))

    expect(result).toMatchObject({
      ok: true,
      fence: 1,
      value: {
        key: 'model',
        value: 'claude-opus-5-5',
        options: { model: 'claude-opus-5-5', effort: 'low' }
      }
    })
    expect(await h.call('agentSession.options', { sessionId: 'chat-0001' })).toMatchObject({
      sessionNeverStarted: true,
      current: { model: 'claude-opus-5-5', effort: 'low' }
    })
  })

  it("refuses an option Claude has no control for, as upstream's optionRejected", async () => {
    const result = await harness().call(
      'agentSession.setOption',
      setOption('interactionMode', 'plan')
    )
    expect(result).toMatchObject({
      ok: false,
      refusal: {
        code: 'agent_session_operation_invalid',
        details: { reason: 'optionRejected' },
        message: 'Claude has no session option named interactionMode.'
      }
    })
  })

  it('answers unknown for a catalog no running chat of this account has listed', async () => {
    const h = harness()
    expect(await h.call('agentSession.modelCatalog', { agent: 'claude' })).toEqual({
      origin: 'unknown'
    })
    expect(
      await h.call('agentSession.modelCatalog', { agent: 'claude', sessionId: 'chat-0001' })
    ).toEqual({ origin: 'unknown' })
    const listed = { origin: 'live-session' as const, models: [], fetchedAt: 4 }
    vi.spyOn(h.registry.get('chat-0001')!, 'modelCatalog').mockReturnValue(listed)
    expect(
      await h.call('agentSession.modelCatalog', { agent: 'claude', sessionId: 'chat-0001' })
    ).toBe(listed)
    await expect(h.call('agentSession.options', { sessionId: 'chat-0404' })).rejects.toThrow(
      'No structured chat chat-0404 is open on this host.'
    )
    expect(
      await h.call('agentSession.setOption', setOption('model', 'x', 'chat-0404'))
    ).toMatchObject({ ok: false, refusal: { code: 'structured_agent_session_unsupported' } })
  })
})
