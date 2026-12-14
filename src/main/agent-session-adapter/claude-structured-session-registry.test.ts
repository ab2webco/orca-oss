import { describe, expect, it, vi } from 'vitest'
import { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'
import type { ClaudeStructuredSession } from './claude-structured-session'

vi.mock('../claude/claude-sdk-connection', () => ({ openClaudeSdkConnection: vi.fn() }))
vi.mock('./claude-structured-launch', () => ({ resolveClaudeStructuredLaunch: vi.fn() }))

const worktree = { worktreeId: 'repo::/tmp/wt', cwd: '/tmp/wt' } as never

function registry(): ClaudeStructuredSessionRegistry {
  return new ClaudeStructuredSessionRegistry(
    () => ({ close: vi.fn(async () => {}) }) as unknown as ClaudeStructuredSession
  )
}

describe('ClaudeStructuredSessionRegistry held state', () => {
  it('reports held when the first chat opens and released when the last one closes', async () => {
    const sessions = registry()
    const changes: boolean[] = []
    sessions.onHeldChanged((held) => changes.push(held))

    expect(sessions.holdsSessions()).toBe(false)
    sessions.create('session-aaaa1111', worktree)
    sessions.create('session-bbbb2222', worktree)
    sessions.create('session-aaaa1111', worktree)
    expect(sessions.holdsSessions()).toBe(true)

    await sessions.close('session-aaaa1111')
    expect(changes).toEqual([true])
    await sessions.close('session-bbbb2222')

    expect(sessions.holdsSessions()).toBe(false)
    expect(changes).toEqual([true, false])
  })

  it('stops telling a listener once it unsubscribes', () => {
    const sessions = registry()
    const listener = vi.fn()
    const unsubscribe = sessions.onHeldChanged(listener)

    unsubscribe()
    sessions.create('session-aaaa1111', worktree)

    expect(listener).not.toHaveBeenCalled()
  })
})
