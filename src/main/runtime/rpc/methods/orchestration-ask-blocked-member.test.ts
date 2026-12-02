import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOrchestrationRpcHarness } from './orchestration-rpc-test-harness'
import { TERMINAL_METHODS } from './terminal'
import { RpcDispatcher } from '../dispatcher'
import type { OrchestrationDb } from '../../orchestration/db'
import type { OrcaRuntimeService } from '../../orca-runtime'
import type { RuntimeTerminalSend } from '../../../../shared/runtime-types'

// ORCA-1541: a lead answered a member blocked in `ask` with `terminal send` after acking the
// question; the text sat queued in the member's input and nothing said the member still waited.
const WORKER_PANE = 'tab_w:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

describe('a member blocked in orchestration ask', () => {
  const h = createOrchestrationRpcHarness()
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService
  let runId: string

  afterEach(() => {
    vi.restoreAllMocks()
    h.cleanup()
  })

  function setup(): void {
    const state = h.setup()
    db = state.db
    runtime = state.runtime
    runId = state.activeRunId!
    vi.mocked(runtime.getTerminalPaneKey).mockImplementation((handle) =>
      handle === 'term_coord' ? h.coordinatorPaneKey : handle === 'term_worker' ? WORKER_PANE : null
    )
    vi.spyOn(runtime, 'notifyMessageArrived').mockImplementation(() => {})
    const task = db.createTask({ spec: 'question work' })
    db.createDispatchContext(task.id, 'term_worker', WORKER_PANE)
  }

  async function terminalSend(text: string): Promise<RuntimeTerminalSend> {
    vi.spyOn(runtime, 'resolveLiveLeafForHandle').mockReturnValue(null)
    vi.spyOn(runtime, 'sendTerminalAgentPrompt').mockResolvedValue({
      handle: 'term_worker',
      accepted: true,
      bytesWritten: text.length
    })
    const response = await new RpcDispatcher({ runtime, methods: TERMINAL_METHODS }).dispatch({
      id: 'rpc_terminal_send',
      authToken: 'token',
      method: 'terminal.send',
      params: {
        terminal: 'term_worker',
        text,
        enter: true,
        agentPrompt: true,
        client: { id: 'orca-cli', type: 'desktop' }
      }
    })
    if (!response.ok) {
      throw new Error(JSON.stringify(response))
    }
    return (response.result as { send: RuntimeTerminalSend }).send
  }

  function answer(questionId: string, body: string): void {
    db.answerQuestion({
      messageId: questionId,
      runId,
      consumerGeneration: db.getRun(runId)!.consumer_generation,
      body
    })
  }

  it('reports a terminal send as queued while the ask waits, and as plain once it returns', async () => {
    setup()
    let sentWhileBlocked: RuntimeTerminalSend | undefined
    let questionId = ''
    vi.spyOn(runtime, 'waitForMessage').mockImplementation(async () => {
      questionId = db.getInbox(10).find((message) => message.type === 'question')!.id
      sentWhileBlocked = await terminalSend('yes, dequeue it')
      answer(questionId, 'yes')
      return 'notified'
    })

    const asked = (await h.call(
      'orchestration.ask',
      { from: 'term_worker', question: 'dequeue #1526?', timeoutMs: 500 },
      { runtime }
    )) as { answer: string }

    expect(asked.answer).toBe('yes')
    expect(sentWhileBlocked).toMatchObject({ accepted: true, blockedInAsk: { questionId } })
    const sentAfter = await terminalSend('carry on')
    expect(sentAfter.accepted).toBe(true)
    expect(sentAfter.blockedInAsk).toBeUndefined()
  })

  it('stops reporting the ask once it times out, though its question stays pending', async () => {
    setup()
    vi.spyOn(runtime, 'waitForMessage').mockResolvedValue('timed_out')

    const asked = (await h.call(
      'orchestration.ask',
      { from: 'term_worker', question: 'still there?', timeoutMs: 1 },
      { runtime }
    )) as { timedOut: boolean; messageId: string }

    expect(asked.timedOut).toBe(true)
    expect(db.getQuestion(asked.messageId)?.status).toBe('pending')
    expect((await terminalSend('hello')).blockedInAsk).toBeUndefined()
  })

  it('names an acked question that has no reply, until the lead answers it', async () => {
    setup()
    vi.spyOn(runtime, 'waitForMessage').mockResolvedValue('timed_out')
    const asked = (await h.call(
      'orchestration.ask',
      { from: 'term_worker', question: 'dequeue #1526?', timeoutMs: 1 },
      { runtime }
    )) as { messageId: string }
    const dispatchId = db.getQuestion(asked.messageId)!.dispatch_id
    const check = (params: Record<string, unknown>) =>
      h.call('orchestration.check', { terminal: 'term_coord', ...params }, { runtime }) as Promise<{
        deliveryId: string | null
        acknowledged: string | null
        unansweredQuestions?: unknown[]
      }>

    const first = await check({})
    const acked = await check({ ack: first.deliveryId })

    expect(acked.acknowledged).toBe(first.deliveryId)
    expect(acked.unansweredQuestions).toEqual([
      { id: asked.messageId, askerHandle: 'term_worker', dispatchId }
    ])

    answer(asked.messageId, 'yes')
    const reacked = await check({ ack: first.deliveryId })
    expect(reacked.acknowledged).toBe(first.deliveryId)
    expect(reacked).not.toHaveProperty('unansweredQuestions')
  })

  it('names no question when the acked batch holds only answered mail', async () => {
    setup()
    db.insertMessage({ from: 'term_worker', to: `run:${runId}`, subject: 'status', runId })
    const check = (params: Record<string, unknown>) =>
      h.call('orchestration.check', { terminal: 'term_coord', ...params }, { runtime }) as Promise<{
        deliveryId: string | null
        unansweredQuestions?: unknown[]
      }>

    const first = await check({})
    const acked = await check({ ack: first.deliveryId })

    expect(acked).not.toHaveProperty('unansweredQuestions')
  })
})
