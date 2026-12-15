import { describe, expect, it } from 'vitest'
import type { CodexAppServerConnection } from '../codex/app-server/codex-app-server-connection-types'
import { CodexStructuredSession } from './codex-structured-session'
import type { OpenCodexConnection } from './codex-thread-connection'

const THREAD_ID = 'saved-thread'

const SAVED_TURN = {
  id: 'turn-1',
  status: 'completed',
  items: [
    { type: 'userMessage', id: 'u1', content: [{ type: 'text', text: 'What changed?' }] },
    { type: 'agentMessage', id: 'a1', text: 'Two files changed.' }
  ]
}

function stubAppServer(requests: string[]): OpenCodexConnection {
  return async () => {
    const connection: CodexAppServerConnection = {
      pid: 1,
      closed: false,
      request: async (method) => {
        requests.push(method)
        if (method === 'thread/resume') {
          return { thread: { id: THREAD_ID }, model: 'gpt-test' }
        }
        if (method === 'thread/turns/list') {
          return { data: [SAVED_TURN], nextCursor: null }
        }
        return { data: [], nextCursor: null }
      },
      notify: () => {},
      respond: () => true,
      respondWithError: () => {},
      close: async () => true
    }
    return connection
  }
}

describe('CodexStructuredSession history after a restart', () => {
  it("shows the resumed thread's saved turns as the chat's rows", async () => {
    const requests: string[] = []
    const session = new CodexStructuredSession('s1', {
      open: stubAppServer(requests),
      launch: () => ({ command: 'codex', args: ['app-server'], cwd: '/repo', env: {} }),
      resumeFrom: THREAD_ID
    })
    await session.restoreHistory()
    const texts = session
      .history({ direction: 'tail', limit: 50 })
      .items.flatMap((item) =>
        item.body.kind === 'message'
          ? item.body.blocks.flatMap((block) => (block.type === 'text' ? [block.text] : []))
          : []
      )
    expect(texts).toEqual(['What changed?', 'Two files changed.'])
    expect(requests).toContain('thread/resume')
    expect(requests).not.toContain('thread/start')
    await session.close()
  })
})
