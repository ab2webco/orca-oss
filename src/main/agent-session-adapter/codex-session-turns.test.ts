import { describe, expect, it } from 'vitest'
import { CodexAppServerRequestError } from '../codex/app-server/codex-app-server-request-error'
import { createCodexDispatchEchoes } from '../codex/structured/turns/codex-structured-dispatch-echo'
import { sendCodexTurn } from './codex-session-turns'
import type { CodexThreadConnection } from './codex-thread-connection'

function compactionRefusal(): CodexAppServerRequestError {
  return new CodexAppServerRequestError(
    'turn/steer',
    -32600,
    'codex app-server turn/steer failed: active turn is not steerable',
    'active turn is not steerable',
    { codexErrorInfo: { activeTurnNotSteerable: { turnKind: 'compact' } } }
  )
}

function stubThread(steerError: Error) {
  const calls: string[] = []
  let endCompaction = (): void => {}
  const thread = {
    threadId: 't1',
    activeTurnIds: ['compact-turn'],
    get runningTurnId() {
      return this.activeTurnIds.at(-1) ?? null
    },
    waitForTurnEnd: () =>
      new Promise<void>((resolve) => {
        endCompaction = () => {
          thread.activeTurnIds.splice(0)
          calls.push('compaction ended')
          resolve()
        }
      }),
    connection: {
      request: async (method: string) => {
        calls.push(method)
        if (method === 'turn/steer') {
          throw steerError
        }
        return { turn: { id: 'turn-2' } }
      }
    }
  }
  return {
    thread: thread as unknown as CodexThreadConnection,
    calls,
    endCompaction: () => endCompaction()
  }
}

describe('sendCodexTurn while Codex compacts the thread', () => {
  it('waits for the compaction to end before it starts the turn Codex would refuse', async () => {
    const { thread, calls, endCompaction } = stubThread(compactionRefusal())
    const sent = sendCodexTurn({
      thread,
      echoes: createCodexDispatchEchoes(),
      clientMessageId: 'c1',
      blocks: [{ type: 'text', text: 'next' }],
      skills: [],
      permissionMode: 'ask',
      turnOptions: {},
      reported: {},
      now: () => 1
    })
    await expect.poll(() => calls).toEqual(['turn/steer'])
    endCompaction()
    await sent
    expect(calls).toEqual(['turn/steer', 'compaction ended', 'turn/start'])
  })

  it('starts right away when the steer failed because the turn already ended', async () => {
    const { thread, calls } = stubThread(new Error('no active turn'))
    await sendCodexTurn({
      thread,
      echoes: createCodexDispatchEchoes(),
      clientMessageId: 'c1',
      blocks: [{ type: 'text', text: 'next' }],
      skills: [],
      permissionMode: 'ask',
      turnOptions: {},
      reported: {},
      now: () => 1
    })
    expect(calls).toEqual(['turn/steer', 'turn/start'])
  })
})
