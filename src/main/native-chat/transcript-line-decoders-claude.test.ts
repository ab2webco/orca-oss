import { describe, expect, it } from 'vitest'
import { decodeClaudeTranscriptLine } from './transcript-line-decoders-claude'

function line(record: Record<string, unknown>): string {
  return JSON.stringify({ uuid: 'u1', timestamp: '2026-12-10T05:10:37.999Z', ...record })
}

describe('decodeClaudeTranscriptLine turn origin (ORCA-1687)', () => {
  it("keeps the origin Claude records for a plugin's prompt", () => {
    const message = decodeClaudeTranscriptLine(
      line({
        type: 'user',
        origin: { kind: 'plugin', name: 'orca-game' },
        message: { role: 'user', content: 'The orca-game plugin sent a message:\nalert Pip idle' }
      }),
      'fallback'
    )
    expect(message?.origin).toEqual({ kind: 'plugin', name: 'orca-game' })
  })

  it("keeps a person's turn marked human, and adds nothing when no origin is recorded", () => {
    const human = decodeClaudeTranscriptLine(
      line({ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Hi' } }),
      'fallback'
    )
    const unmarked = decodeClaudeTranscriptLine(
      line({ type: 'user', message: { role: 'user', content: 'Hi' } }),
      'fallback'
    )
    expect(human?.origin).toEqual({ kind: 'human' })
    expect(unmarked).not.toHaveProperty('origin')
  })

  it('puts no origin on tool results or assistant turns', () => {
    const toolResult = decodeClaudeTranscriptLine(
      line({
        type: 'user',
        origin: { kind: 'human' },
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }]
        }
      }),
      'fallback'
    )
    const assistant = decodeClaudeTranscriptLine(
      line({
        type: 'assistant',
        origin: { kind: 'human' },
        message: { content: [{ type: 'text', text: 'Done.' }] }
      }),
      'fallback'
    )
    expect(toolResult?.role).toBe('tool')
    expect(toolResult).not.toHaveProperty('origin')
    expect(assistant).not.toHaveProperty('origin')
  })
})
