import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it, vi } from 'vitest'
import type {
  ClaudeSdkConnection,
  ClaudeSdkConnectionLaunch
} from '../claude/claude-sdk-connection'
import { ClaudeStructuredSession } from './claude-structured-session'

function chat() {
  let onMessage: (message: SDKMessage) => void = () => {}
  const control = {
    interrupt: vi.fn(async () => undefined),
    setModel: vi.fn(async () => undefined),
    applyFlagSettings: vi.fn(async () => undefined),
    supportedModels: vi.fn(async () => [
      {
        value: 'default',
        displayName: 'Default',
        description: '',
        resolvedModel: 'claude-sonnet-5'
      }
    ])
  }
  const open = vi.fn(
    async (_launch: ClaudeSdkConnectionLaunch, handlers: { onMessage: typeof onMessage }) => {
      onMessage = handlers.onMessage
      return {
        send: vi.fn(),
        sendContent: vi.fn(),
        control,
        close: vi.fn(async () => ({ kind: 'closed' as const })),
        ended: new Promise(() => {})
      } as unknown as ClaudeSdkConnection
    }
  )
  const session = new ClaudeStructuredSession('chat-1', {
    open,
    launch: async () => ({
      cwd: '/w',
      env: {},
      pathToClaudeCodeExecutable: 'claude',
      options: { model: 'from-settings' }
    }),
    now: () => 3
  })
  return {
    session,
    open,
    control,
    deliver: (message: unknown) => onMessage(message as SDKMessage)
  }
}

const hello = {
  clientMessageId: 'm1',
  text: 'hi',
  content: [{ type: 'text' as const, text: 'hi' }]
}

describe('ClaudeStructuredSession options', () => {
  it('launches Claude with the model and effort picked before the first message', async () => {
    const { session, open, control } = chat()
    await session.setOption('model', 'claude-opus-5-5')
    await session.setOption('effort', 'high')
    expect(control.setModel).not.toHaveBeenCalled()

    await session.send(hello)

    expect(open.mock.calls[0][0].options).toMatchObject({
      model: 'claude-opus-5-5',
      effort: 'high'
    })
  })

  it('changes a running chat through the SDK and reports what Claude started with', async () => {
    const { session, control, deliver } = chat()
    expect(session.readOptions()).toMatchObject({ sessionNeverStarted: true, modelsKnown: false })

    await session.send(hello)
    deliver({
      type: 'system',
      subtype: 'init',
      session_id: 'claude-1',
      slash_commands: [],
      model: 'default',
      permissionMode: 'acceptEdits'
    })
    await vi.waitFor(() => expect(session.modelCatalog().origin).toBe('live-session'))
    expect(session.readOptions()).toMatchObject({
      sessionNeverStarted: false,
      listedModelIds: ['claude-sonnet-5'],
      current: { model: 'claude-sonnet-5', reportedPermissionMode: 'acceptEdits' }
    })

    await session.setOption('model', 'claude-opus-5-5')
    expect(control.setModel).toHaveBeenCalledWith('claude-opus-5-5')
    expect(session.readOptions().current.model).toBe('claude-opus-5-5')
  })

  it("lists a restored chat's models from the account before Claude restarts, so its picks apply", async () => {
    const accountModels = vi.fn(async () => ({
      models: [
        {
          value: 'claude-opus-5-5',
          displayName: 'Opus 5.5',
          description: '',
          supportsFastMode: true
        }
      ],
      fetchedAt: 2
    }))
    const restored = new ClaudeStructuredSession('chat-2', {
      open: vi.fn(),
      launch: vi.fn(),
      resumeFrom: 'claude-9',
      picks: { fastMode: 'true' },
      accountModels
    })

    const options = await restored.currentOptions()

    expect(options).toMatchObject({
      sessionNeverStarted: false,
      listedModelIds: ['claude-opus-5-5'],
      fastModeSupport: { supported: true },
      current: { fastMode: true }
    })
    expect(restored.modelCatalog()).toMatchObject({ origin: 'probe', fetchedAt: 2 })
  })

  it('leaves a new chat to the launch catalog, as before', async () => {
    const accountModels = vi.fn(async () => null)
    const fresh = new ClaudeStructuredSession('chat-3', {
      open: vi.fn(),
      launch: vi.fn(),
      accountModels
    })

    expect(await fresh.currentOptions()).toMatchObject({
      sessionNeverStarted: true,
      modelsKnown: false
    })
    expect(accountModels).not.toHaveBeenCalled()
  })

  it('reports the Fast mode state Claude restates on its frames, as upstream does', async () => {
    const { session, deliver } = chat()
    await session.send(hello)
    expect(session.readOptions().current).not.toHaveProperty('fastModeState')

    deliver({
      type: 'system',
      subtype: 'init',
      session_id: 'claude-1',
      slash_commands: [],
      model: 'claude-opus-5-5',
      permissionMode: 'default',
      fast_mode_state: 'off'
    })
    expect(session.readOptions().current.fastModeState).toBe('off')

    deliver({
      type: 'result',
      subtype: 'success',
      is_error: false,
      duration_ms: 5,
      fast_mode_state: 'cooldown'
    })
    expect(session.readOptions().current.fastModeState).toBe('cooldown')

    deliver({ type: 'result', subtype: 'success', is_error: false, fast_mode_state: 'turbo' })
    expect(session.readOptions().current.fastModeState).toBe('cooldown')
  })
})
