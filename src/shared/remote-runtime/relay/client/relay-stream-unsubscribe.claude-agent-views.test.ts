import { describe, expect, it } from 'vitest'
import { buildStreamUnsubscribe } from './relay-stream-unsubscribe'

describe('Claude agent view stream release', () => {
  it('names the opening request so the host can end the stream', () => {
    expect(buildStreamUnsubscribe('terminal.subscribeClaudeAgentViews', null, 'req-1')).toEqual({
      method: 'terminal.unsubscribeClaudeAgentViews',
      params: { subscriptionId: 'req-1' }
    })
  })
})
