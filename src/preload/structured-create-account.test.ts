import { describe, expect, it } from 'vitest'
import { armStructuredCreateAccount, withPendingCreateAccount } from './structured-create-account'

describe('structured create account', () => {
  it('adds the armed account to that worktree create, once', () => {
    armStructuredCreateAccount({ worktreeId: 'w1', claudeAccountId: 'acc' }, 1000)
    const params = { worktree: 'id:w1', agent: 'claude' }
    expect(withPendingCreateAccount('agentSession.create', params, 2000)).toEqual({
      ...params,
      claudeAccountId: 'acc'
    })
    expect(withPendingCreateAccount('agentSession.create', params, 2001)).toBe(params)
  })

  it('leaves other methods and other worktrees alone', () => {
    armStructuredCreateAccount({ worktreeId: 'w2', claudeAccountId: 'acc' }, 1000)
    const params = { worktree: 'id:other' }
    expect(withPendingCreateAccount('agentSession.create', params, 1001)).toBe(params)
    expect(withPendingCreateAccount('agentSession.send', { worktree: 'id:w2' }, 1001)).toEqual({
      worktree: 'id:w2'
    })
  })

  it('drops an armed account that is too old', () => {
    armStructuredCreateAccount({ worktreeId: 'w3', claudeAccountId: 'acc' }, 1000)
    const params = { worktree: 'id:w3' }
    expect(withPendingCreateAccount('agentSession.create', params, 100_000)).toBe(params)
  })
})
