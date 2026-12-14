import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CanUseTool, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentSessionSubscribeEvent } from '../../shared/agent-session/agent-session-wire'
import {
  openClaudeSdkConnection,
  type ClaudeSdkConnection,
  type ClaudeSdkConnectionEnd
} from '../claude/claude-sdk-connection'
import { ClaudeStructuredSession } from './claude-structured-session'

const FAKE_CLI = join(__dirname, '..', 'claude', '__tests__', 'fake-claude-stream-json-cli.mjs')

function stubConnection() {
  let onMessage: (message: SDKMessage) => void = () => {}
  let finish: (end: ClaudeSdkConnectionEnd) => void = () => {}
  const sendContent = vi.fn()
  const interrupt = vi.fn(async () => undefined)
  const connection = {
    send: vi.fn(),
    sendContent,
    control: { interrupt },
    close: vi.fn(async () => ({ kind: 'closed' as const })),
    ended: new Promise<ClaudeSdkConnectionEnd>((resolve) => {
      finish = resolve
    })
  } as unknown as ClaudeSdkConnection
  let launched: { options?: { canUseTool?: CanUseTool } } = {}
  const open = vi.fn(async (launch: typeof launched, handlers: { onMessage: typeof onMessage }) => {
    launched = launch
    onMessage = handlers.onMessage
    return connection
  })
  return {
    open,
    sendContent,
    interrupt,
    deliver: (message: unknown) => onMessage(message as SDKMessage),
    finish: (end: ClaudeSdkConnectionEnd) => finish(end),
    canUseTool: () => launched.options!.canUseTool!
  }
}

function session(stub: ReturnType<typeof stubConnection>) {
  return new ClaudeStructuredSession('chat-1', {
    open: stub.open,
    launch: async () => ({ cwd: '/w', env: {}, pathToClaudeCodeExecutable: 'claude' }),
    now: () => 5
  })
}

const send = (id: string, text: string) => ({
  clientMessageId: id,
  text,
  content: [{ type: 'text' as const, text }]
})

describe('ClaudeStructuredSession', () => {
  it('starts a subscriber with a snapshot and streams the turn as batches', async () => {
    const stub = stubConnection()
    const chat = session(stub)
    const events: AgentSessionSubscribeEvent[] = []
    chat.subscribe((event) => events.push(event), 50)

    const submission = await chat.send(send('m1', 'hi'))
    stub.deliver({
      type: 'system',
      subtype: 'init',
      session_id: 'claude-1',
      slash_commands: ['compact']
    })
    stub.deliver({
      type: 'assistant',
      message: { id: 'msg_1', content: [{ type: 'text', text: 'hello' }] }
    })
    stub.deliver({ type: 'result', subtype: 'success', is_error: false, duration_ms: 3 })

    expect(events[0]).toMatchObject({ type: 'snapshot', sessionId: 'chat-1', fence: 1 })
    expect(submission).toMatchObject({ clientMessageId: 'm1', dispatchState: 'accepted' })
    expect(stub.sendContent).toHaveBeenCalledWith([{ type: 'text', text: 'hi' }], undefined)
    expect(chat.claudeSessionId).toBe('claude-1')
    expect(chat.commandCatalog()).toEqual([
      { name: 'compact', kind: 'command', kindUnspecified: true }
    ])
    const bodies = chat
      .history({ direction: 'tail', limit: 50 })
      .items.map((item) => item.body.kind)
    expect(bodies).toEqual(['turn', 'message', 'message'])
    expect(chat.working).toBe(false)
  })

  it('steers a message sent during a running turn and replays a repeated send', async () => {
    const stub = stubConnection()
    const chat = session(stub)
    await chat.send(send('m1', 'first'))
    await chat.send(send('m2', 'also this'))
    const again = await chat.send(send('m2', 'also this'))

    expect(stub.sendContent).toHaveBeenNthCalledWith(
      2,
      [{ type: 'text', text: 'also this' }],
      'next'
    )
    expect(stub.sendContent).toHaveBeenCalledTimes(2)
    expect(again.clientMessageId).toBe('m2')
  })

  it('interrupts a running turn and closes it when the CLI ends', async () => {
    const stub = stubConnection()
    const chat = session(stub)
    expect(await chat.cancel()).toBe(false)
    await chat.send(send('m1', 'long job'))

    expect(await chat.cancel()).toBe(true)
    expect(stub.interrupt).toHaveBeenCalledTimes(1)
    stub.finish({ kind: 'failed', message: 'gone' })
    await expect.poll(() => chat.ended).toEqual({ kind: 'failed', message: 'gone' })
    const turn = chat
      .history({ direction: 'tail', limit: 50 })
      .items.find((item) => item.body.kind === 'turn')
    expect(turn?.body).toMatchObject({ state: 'interrupted', outcome: 'cancellation' })
  })
})

describe('ClaudeStructuredSession sent message', () => {
  it('journals the blocks the person sent, so an attached image shows as an image', async () => {
    const stub = stubConnection()
    const chat = session(stub)
    const blocks = [
      { type: 'text' as const, text: '[Image #1] which colors?' },
      { type: 'image-ref' as const, path: '/pastes/a.png' }
    ]
    await chat.send({ ...send('m1', '[Image #1] which colors?\n[image: /pastes/a.png]'), blocks })

    const user = chat
      .history({ direction: 'tail', limit: 50 })
      .items.find((item) => item.itemId === 'm1')
    expect(user?.body).toEqual({ kind: 'message', role: 'user', blocks })
  })

  it('ends a stopped turn as a cancellation when the CLI reports the abort as an error', async () => {
    const stub = stubConnection()
    const chat = session(stub)
    await chat.send(send('m1', 'long job'))
    await chat.cancel()
    stub.deliver({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      duration_ms: 3000
    })

    const turn = chat
      .history({ direction: 'tail', limit: 50 })
      .items.find((item) => item.body.kind === 'turn')
    expect(turn?.body).toMatchObject({ state: 'interrupted', outcome: 'cancellation' })
  })
})

describe('ClaudeStructuredSession tool approvals', () => {
  it("cancels an open ask when the chat's process ends", async () => {
    const stub = stubConnection()
    const chat = session(stub)
    await chat.send(send('m1', 'list files'))
    const asked = stub.canUseTool()(
      'Bash',
      { command: 'ls' },
      {
        signal: new AbortController().signal,
        toolUseID: 'tool-1',
        requestId: 'request-1'
      }
    )

    stub.finish({ kind: 'exited', code: 1, stderr: '' } as unknown as ClaudeSdkConnectionEnd)

    expect(await asked).toMatchObject({ behavior: 'deny', interrupt: true })
    const row = chat
      .history({ direction: 'tail', limit: 50 })
      .items.find((item) => item.body.kind === 'approval')
    expect(row?.body).toMatchObject({ resolution: { state: 'cancelled' } })
  })
})

describe('ClaudeStructuredSession over the Agent SDK', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('runs one turn through the real SDK into the journal', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'orca-structured-session-'))
    dirs.push(cwd)
    const env = Object.fromEntries(
      Object.entries({ ...process.env, FAKE_CLAUDE_ASSISTANT: '1' }).filter(
        (entry): entry is [string, string] => entry[1] !== undefined
      )
    )
    const chat = new ClaudeStructuredSession('chat-sdk', {
      open: (launch, handlers) =>
        openClaudeSdkConnection(launch, handlers, { closeGraceMs: 20_000 }),
      launch: async () => ({
        cwd,
        env,
        pathToClaudeCodeExecutable: FAKE_CLI,
        options: { executable: 'node', settingSources: [] }
      })
    })

    await chat.send(send('m1', 'ping'))
    await expect
      .poll(() => chat.history({ direction: 'tail', limit: 50 }).items.map((item) => item.body))
      .toEqual([
        expect.objectContaining({ kind: 'turn', state: 'completed', outcome: 'success' }),
        expect.objectContaining({ kind: 'message', role: 'user' }),
        expect.objectContaining({
          kind: 'message',
          role: 'assistant',
          blocks: [{ type: 'text', text: 'answer:ping' }]
        })
      ])
    expect(chat.commandCatalog()?.map((command) => command.name)).toEqual(['compact', 'review'])
    await chat.close()
  })

  it("asks the person before Claude runs a tool, and Claude hears the person's answer", async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'orca-structured-session-'))
    dirs.push(cwd)
    const env = Object.fromEntries(
      Object.entries({ ...process.env, FAKE_CLAUDE_ASK_TOOL: '1' }).filter(
        (entry): entry is [string, string] => entry[1] !== undefined
      )
    )
    const chat = new ClaudeStructuredSession('chat-sdk-ask', {
      open: (launch, handlers) =>
        openClaudeSdkConnection(launch, handlers, { closeGraceMs: 20_000 }),
      launch: async () => ({
        cwd,
        env,
        pathToClaudeCodeExecutable: FAKE_CLI,
        options: { executable: 'node', settingSources: [] }
      })
    })
    const approval = () =>
      chat
        .history({ direction: 'tail', limit: 50 })
        .items.find((item) => item.body.kind === 'approval')

    await chat.send(send('m1', 'list files'))
    await expect.poll(() => approval()?.body).toMatchObject({ kind: 'approval', toolName: 'Bash' })
    expect(
      chat.respondToPrompt(
        { itemId: approval()!.itemId, kind: 'approval', expectedRevision: 1 },
        { kind: 'option', optionId: 'deny', feedback: 'not now' },
        'desktop'
      )
    ).toBe('resolved')

    await expect
      .poll(
        () =>
          chat
            .history({ direction: 'tail', limit: 50 })
            .items.find((item) => item.body.kind === 'message' && item.body.role === 'assistant')
            ?.body
      )
      .toMatchObject({
        blocks: [
          { type: 'text', text: 'permission:deny:The user denied this action and said:\nnot now' }
        ]
      })
    expect(approval()?.body).toMatchObject({
      resolution: { state: 'resolved', feedback: 'not now' }
    })
    await chat.close()
  })
})
