import { describe, expect, it } from 'vitest'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { agentSessionStatusMethods } from './agent-session-status-method'
import type { TurnEdgeEvent } from './agent-session-turn-edges'
import { init, result, send, statusFeedHarness } from './__tests__/status-feed-harness'

const ask = (h: ReturnType<typeof statusFeedHarness>, toolUseID: string) =>
  void h.canUseTool()(
    'Bash',
    { command: 'ls' },
    { signal: new AbortController().signal, toolUseID, requestId: `request-${toolUseID}` }
  )

describe('turn completion edges', () => {
  it('sends one completion when a running turn ends, with its verdict and where it ran', async () => {
    const h = statusFeedHarness()
    const chat = h.open('chat-1')
    const edges: TurnEdgeEvent[] = []
    h.feed.subscribeEdges((edge) => edges.push(edge), false)

    await chat.send(send('m1', 'go'))
    h.deliver(init)
    h.deliver(result)
    h.deliver(result)

    expect(edges).toEqual([
      {
        type: 'completion',
        completion: {
          journalCursor: expect.objectContaining({ sequence: expect.any(Number) }),
          scope: {
            executionHostId: 'local',
            wslDistro: null,
            workspaceId: 'r1::/repo/wt',
            workspaceKind: 'git-worktree'
          },
          sessionId: 'chat-1',
          turnId: 'turn-1',
          outcome: 'success',
          completedAt: 5
        }
      }
    ])
  })

  it('says a turn ended waiting on the person, and raises the prompt only for subscribers who asked', async () => {
    const h = statusFeedHarness()
    const chat = h.open('chat-2')
    const withPrompts: TurnEdgeEvent[] = []
    const completionsOnly: TurnEdgeEvent[] = []
    h.feed.subscribeEdges((edge) => withPrompts.push(edge), true)
    h.feed.subscribeEdges((edge) => completionsOnly.push(edge), false)

    await chat.send(send('m1', 'list files'))
    ask(h, 'tool-1')
    h.deliver({ ...result, subtype: 'error_during_execution', is_error: true })

    expect(withPrompts.map((edge) => edge.type)).toEqual(['prompt', 'completion'])
    expect(withPrompts[0]).toMatchObject({
      prompt: { sessionId: 'chat-2', promptId: 'claude-prompt:tool-1' }
    })
    expect(withPrompts[0]).not.toHaveProperty('prompt.asksOnlyQuestions')
    expect(completionsOnly).toEqual([withPrompts[1]])
    expect(completionsOnly[0]).toMatchObject({
      completion: { outcome: 'failure', awaitingUser: true }
    })
  })

  it('marks a prompt that is a question, so its alert can say Claude asked rather than blocked', async () => {
    const h = statusFeedHarness()
    const chat = h.open('chat-3')
    const edges: TurnEdgeEvent[] = []
    h.feed.subscribeEdges((edge) => edges.push(edge), true)

    await chat.send(send('m1', 'set up the db'))
    void h.canUseTool()(
      'AskUserQuestion',
      { questions: [{ question: 'Which database?', options: [{ label: 'Postgres' }] }] },
      { signal: new AbortController().signal, toolUseID: 'tool-q', requestId: 'request-q' }
    )

    expect(edges).toEqual([
      expect.objectContaining({
        type: 'prompt',
        prompt: expect.objectContaining({ asksOnlyQuestions: true })
      })
    ])
  })

  it('sends no completion for the turns of a saved conversation read back into the chat', async () => {
    const h = statusFeedHarness()
    const chat = h.open('chat-7', { resumeFrom: 'claude-old' })
    const edges: TurnEdgeEvent[] = []
    h.feed.subscribeEdges((edge) => edges.push(edge), true)

    await chat.restoreHistory(async () => [
      { type: 'user', uuid: 'u1', message: { role: 'user', content: 'before' } },
      {
        type: 'assistant',
        uuid: 'a1',
        parentUuid: 'u1',
        message: { content: [{ type: 'text', text: 'ok' }] }
      }
    ])

    expect(chat.history({ direction: 'tail', limit: 10 }).items).toHaveLength(3)
    expect(edges).toEqual([])
  })

  it('sends nothing for the ended turns of a conversation it already held', async () => {
    const h = statusFeedHarness()
    const chat = h.open('chat-4')
    await chat.send(send('m1', 'go'))
    h.deliver(init)
    h.deliver(result)
    const edges: TurnEdgeEvent[] = []

    h.feed.subscribeEdges((edge) => edges.push(edge), true)
    h.open('chat-5')

    expect(edges).toEqual([])
  })
})

describe('agentSession.subscribeTurnCompletions', () => {
  it('streams completions, and prompts when asked, until the caller aborts', async () => {
    const h = statusFeedHarness()
    const chat = h.open('chat-6')
    const method = agentSessionStatusMethods(h.feed).find(
      (candidate) => candidate.name === 'agentSession.subscribeTurnCompletions'
    ) as RpcAnyMethod
    const controller = new AbortController()
    const emitted: TurnEdgeEvent[] = []

    const streaming = method.handler(
      method.params!.parse({ includePrompts: true }),
      { signal: controller.signal } as unknown as RpcContext,
      (event: unknown) => emitted.push(event as TurnEdgeEvent)
    )
    await chat.send(send('m1', 'list files'))
    ask(h, 'tool-1')
    controller.abort()
    await streaming
    ask(h, 'tool-2')

    expect(emitted).toEqual([expect.objectContaining({ type: 'prompt' })])
  })
})
