import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import { boundedPayload, ClaudeSdkJournalProjector } from './claude-sdk-journal-projection'

const sdk = (message: unknown): SDKMessage => message as SDKMessage

function projector() {
  return new ClaudeSdkJournalProjector(() => 1000)
}

const streamStart = sdk({
  type: 'stream_event',
  event: { type: 'message_start', message: { id: 'msg_1' } }
})
const textDelta = (text: string) =>
  sdk({
    type: 'stream_event',
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }
  })

describe('ClaudeSdkJournalProjector', () => {
  it('opens a turn with the person message and writes it inside that turn', () => {
    const rows = projector().userSent('user-1', [{ type: 'text', text: 'hello' }])

    expect(rows).toEqual([
      {
        itemId: 'turn:user-1',
        body: {
          kind: 'turn',
          turnId: 'turn-1',
          state: 'running',
          startedAt: 1000,
          userItemId: 'user-1'
        },
        turnScope: { kind: 'turn', turnItemId: 'turn:user-1' }
      },
      {
        itemId: 'user-1',
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'hello' }] },
        turnScope: { kind: 'turn', turnItemId: 'turn:user-1' }
      }
    ])
  })

  it('grows one assistant row from stream deltas and settles it with the final message', () => {
    const p = projector()
    p.userSent('user-1', [{ type: 'text', text: 'hi' }])
    p.project(streamStart)
    p.project(textDelta('Hel'))
    const partial = p.project(textDelta('lo'))
    const final = p.project(
      sdk({
        type: 'assistant',
        message: { id: 'msg_1', content: [{ type: 'text', text: 'Hello' }] }
      })
    )

    expect(partial[0]).toMatchObject({ itemId: 'msg_1:0', body: { blocks: [{ text: 'Hello' }] } })
    expect(final).toEqual([
      {
        itemId: 'msg_1:0',
        body: { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text: 'Hello' }] },
        turnScope: { kind: 'turn', turnItemId: 'turn:user-1' }
      }
    ])
  })

  it('writes thinking as reasoning and a tool call that its result then settles', () => {
    const p = projector()
    p.userSent('user-1', [{ type: 'text', text: 'run it' }])
    const rows = p.project(
      sdk({
        type: 'assistant',
        message: {
          id: 'msg_2',
          content: [
            { type: 'thinking', thinking: 'plan' },
            { type: 'tool_use', id: 'toolu_1', name: 'Bash', input: { command: 'ls' } }
          ]
        }
      })
    )
    const settled = p.project(
      sdk({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'a.ts' }] }
      })
    )
    const failed = p.project(
      sdk({
        type: 'user',
        message: {
          content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'no', is_error: true }]
        }
      })
    )

    expect(rows.map((row) => row.body)).toEqual([
      {
        kind: 'message',
        role: 'reasoning',
        blocks: [{ type: 'text', text: 'plan' }],
        state: 'completed',
        completedAt: 1000
      },
      {
        kind: 'tool-call',
        name: 'Bash',
        input: { command: 'ls' },
        callId: 'toolu_1',
        state: 'running'
      }
    ])
    expect(settled[0]).toMatchObject({
      itemId: 'tool:toolu_1',
      body: { state: 'completed', name: 'Bash', output: { head: 'a.ts', truncated: false } }
    })
    expect(failed[0].body).toMatchObject({ state: 'failed' })
  })

  it('ends the turn with the result verdict and opens a new one for the next message', () => {
    const p = projector()
    p.userSent('user-1', [{ type: 'text', text: 'hi' }])
    const end = p.project(
      sdk({ type: 'result', subtype: 'success', is_error: false, duration_ms: 42 })
    )
    const next = p.userSent('user-2', [{ type: 'text', text: 'again' }])

    expect(end[0].body).toEqual({
      kind: 'turn',
      turnId: 'turn-1',
      state: 'completed',
      startedAt: 1000,
      userItemId: 'user-1',
      outcome: 'success',
      completedAt: 1000,
      durationMs: 42
    })
    expect(next[0]).toMatchObject({
      itemId: 'turn:user-2',
      body: { turnId: 'turn-2', state: 'running' }
    })
  })

  it('settles each block the CLI sends as its own assistant frame on the row its deltas grew', () => {
    const p = projector()
    p.userSent('user-1', [{ type: 'text', text: 'hi' }])
    const delta = (index: number, delta: unknown) =>
      sdk({ type: 'stream_event', event: { type: 'content_block_delta', index, delta } })
    const frame = (block: unknown) =>
      sdk({ type: 'assistant', message: { id: 'msg_3', content: [block] } })
    const written = [
      ...p.project(
        sdk({ type: 'stream_event', event: { type: 'message_start', message: { id: 'msg_3' } } })
      ),
      ...p.project(delta(0, { type: 'thinking_delta', thinking: 'plan' })),
      ...p.project(frame({ type: 'thinking', thinking: 'plan' })),
      ...p.project(delta(1, { type: 'text_delta', text: 'Guard' })),
      ...p.project(frame({ type: 'text', text: 'Guardians' }))
    ]

    const last = new Map(written.map((row) => [row.itemId, row.body]))
    expect([...last.keys()]).toEqual(['msg_3:0', 'msg_3:1'])
    expect(last.get('msg_3:0')).toMatchObject({ role: 'reasoning', state: 'completed' })
    expect(last.get('msg_3:1')).toMatchObject({
      role: 'assistant',
      blocks: [{ type: 'text', text: 'Guardians' }]
    })
  })

  it('ends a turn the person stopped as a cancellation, and an unasked error as a failure', () => {
    const aborted = sdk({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      duration_ms: 3000
    })
    const stopped = projector()
    stopped.userSent('user-1', [{ type: 'text', text: 'long' }])
    stopped.stopRequested()
    const failed = projector()
    failed.userSent('user-1', [{ type: 'text', text: 'long' }])

    expect(stopped.project(aborted)[0].body).toMatchObject({
      state: 'interrupted',
      outcome: 'cancellation',
      durationMs: 3000
    })
    expect(failed.project(aborted)[0].body).toMatchObject({
      state: 'completed',
      outcome: 'failure'
    })
    stopped.userSent('user-2', [{ type: 'text', text: 'next' }])
    expect(
      stopped.project(sdk({ type: 'result', subtype: 'error_during_execution', is_error: true }))[0]
        .body
    ).toMatchObject({ outcome: 'failure' })
  })

  it('closes the open turn as a cancellation when the person stops it', () => {
    const p = projector()
    p.userSent('user-1', [{ type: 'text', text: 'hi' }])

    expect(p.interrupted()[0].body).toMatchObject({ state: 'interrupted', outcome: 'cancellation' })
    expect(p.interrupted()).toEqual([])
    expect(p.openTurnItemId).toBeNull()
  })
})

describe('boundedPayload', () => {
  it('keeps short text whole and cuts long text to its head with the full size and digest', () => {
    expect(boundedPayload('abc')).toMatchObject({ head: 'abc', byteLength: 3, truncated: false })
    const long = boundedPayload('x'.repeat(20_000))
    expect(long).toMatchObject({ byteLength: 20_000, truncated: true })
    expect(long.head).toHaveLength(16_384)
    expect(long.digest).toMatch(/^[0-9a-f]{64}$/)
  })
})
