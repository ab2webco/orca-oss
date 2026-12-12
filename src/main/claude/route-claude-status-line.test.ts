import { describe, expect, it, vi } from 'vitest'
import type { ClaudeStatusLineRateLimits } from '../../shared/claude-statusline-rate-limits'
import { routeClaudeStatusLine } from './route-claude-status-line'

function event(overrides: Partial<ClaudeStatusLineRateLimits>): ClaudeStatusLineRateLimits {
  return { configDir: null, fiveHour: null, sevenDay: null, model: 'Opus 5.5', ...overrides }
}

describe('routeClaudeStatusLine', () => {
  it('keeps a model-only line from before the first reply out of every usage path', () => {
    const chat = vi.fn()
    const usage = vi.fn()
    routeClaudeStatusLine(event({ effort: 'high', paneKey: 'p' }), { chat, usage })
    expect(usage).not.toHaveBeenCalled()
    expect(chat).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'Opus 5.5', effort: 'high' })
    )
  })

  it('sends a line with a usage window to the usage paths and then to the chat', () => {
    const calls: string[] = []
    routeClaudeStatusLine(event({ sevenDay: { used_percentage: 40 } }), {
      chat: () => calls.push('chat'),
      usage: () => calls.push('usage')
    })
    expect(calls).toEqual(['usage', 'chat'])
  })
})
