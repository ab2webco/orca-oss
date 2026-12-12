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
    const rows = projector().userSent('user-1', 'hello')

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
    p.userSent('user-1', 'hi')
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
    p.userSent('user-1', 'run it')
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
    p.userSent('user-1', 'hi')
    const end = p.project(
      sdk({ type: 'result', subtype: 'success', is_error: false, duration_ms: 42 })
    )
    const next = p.userSent('user-2', 'again')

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

  it('closes the open turn as a cancellation when the person stops it', () => {
    const p = projector()
    p.userSent('user-1', 'hi')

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
