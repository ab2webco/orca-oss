import { describe, expect, it } from 'vitest'
import type {
  CodexAppServerConnection,
  CodexAppServerConnectionHandlers
} from '../codex/app-server/codex-app-server-connection-types'
import { CodexAppServerRequestError } from '../codex/app-server/codex-app-server-request-error'
import { CodexStructuredSession } from './codex-structured-session'
import type { OpenCodexConnection } from './codex-thread-connection'

const THREAD = 'saved-thread'

function stubAppServer(compact: 'runs' | 'refused') {
  const requests: string[] = []
  let handlers: CodexAppServerConnectionHandlers = {}
  const notify = (method: string, params: Record<string, unknown>) =>
    handlers.onNotification?.(method, { threadId: THREAD, ...params })
  const open: OpenCodexConnection = async (_launch, given) => {
    handlers = given ?? {}
    const connection: CodexAppServerConnection = {
      pid: 1,
      closed: false,
      request: async (method) => {
        requests.push(method)
        if (method === 'thread/resume') {
          return { thread: { id: THREAD }, model: 'gpt-test' }
        }
        if (method === 'thread/compact/start') {
          if (compact === 'refused') {
            throw new CodexAppServerRequestError(
              method,
              -32600,
              'codex app-server thread/compact/start failed: a turn is running',
              'a turn is running'
            )
          }
          queueMicrotask(() => {
            const item = { type: 'contextCompaction', id: 'compaction-1' }
            notify('turn/started', { turn: { id: 'compact-turn', status: 'inProgress' } })
            notify('item/started', { turnId: 'compact-turn', item })
            notify('item/completed', { turnId: 'compact-turn', item })
            notify('turn/completed', { turn: { id: 'compact-turn', status: 'completed' } })
          })
          return {}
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
  const session = new CodexStructuredSession('s1', {
    open,
    launch: () => ({ command: 'codex', args: ['app-server'], cwd: '/repo', env: {} }),
    resumeFrom: THREAD
  })
  return { session, requests }
}

function bodies(session: CodexStructuredSession) {
  return session.history({ direction: 'tail', limit: 50 }).items.map((item) => item.body)
}

describe('CodexStructuredSession /compact', () => {
  it('advertises /compact to the composer', () => {
    expect(stubAppServer('runs').session.readOptions().conversationCommands).toEqual(['compact'])
  })

  it("runs thread/compact/start and settles the command's turn when Codex's compaction ends", async () => {
    const { session, requests } = stubAppServer('runs')
    const result = await session.compact('c1')
    expect(result).toEqual({ command: 'compact', state: 'completed' })
    expect(requests).toContain('thread/compact/start')
    const command = bodies(session).find((body) => body.kind === 'message')
    expect(command).toMatchObject({ role: 'user', command: { name: 'compact' } })
    await expect
      .poll(() => bodies(session).find((body) => body.kind === 'turn'))
      .toMatchObject({ turnId: 'compact:c1', state: 'completed', outcome: 'success' })
    await session.close()
  })

  it('ends the command as failed with Codex’s reason when Codex refuses it', async () => {
    const { session } = stubAppServer('refused')
    const result = await session.compact('c1')
    expect(result.error).toMatch(/a turn is running/)
    const turn = bodies(session).find((body) => body.kind === 'turn')
    expect(turn).toMatchObject({ turnId: 'compact:c1', state: 'completed', outcome: 'failure' })
    expect(bodies(session).some((body) => body.kind === 'status')).toBe(true)
    await session.close()
  })
})
