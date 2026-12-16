import { describe, expect, it } from 'vitest'
import { getCleanupRequest } from './remote-runtime-shared-control-protocol'

describe('Claude agent view stream release', () => {
  it('names the opening request so a paired host ends the stream', () => {
    expect(
      getCleanupRequest({
        method: 'terminal.subscribeClaudeAgentViews',
        params: null,
        requestId: 'req-1'
      } as never)
    ).toEqual({
      method: 'terminal.unsubscribeClaudeAgentViews',
      params: { subscriptionId: 'req-1' }
    })
  })
})
