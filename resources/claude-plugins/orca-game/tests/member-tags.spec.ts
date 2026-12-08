import { describe, expect, it } from 'vitest'

import { parseGameState } from '../hooks/game-state'
import { memberPhaseOf } from '../hooks/state-report'
import type { GameMemberAccount } from '../types'

const NOW = 1_000_000

const stateWith = (agent: Record<string, unknown>) =>
  JSON.stringify({
    agents: [
      {
        paneKey: 'tab-1:m',
        displayName: 'CIN-5',
        agentType: 'codex',
        state: 'idle',
        toolName: null,
        isLeader: false,
        isMember: true,
        ...agent
      }
    ]
  })

describe('member limit', () => {
  it("keeps a member's usage limit and drops a malformed one", () => {
    expect(parseGameState(stateWith({ limit: { resetsAt: NOW } }))?.agents[0]?.limit).toEqual({
      resetsAt: NOW
    })
    expect(parseGameState(stateWith({ limit: { resetsAt: null } }))?.agents[0]?.limit).toEqual({
      resetsAt: null
    })
    expect(
      parseGameState(stateWith({ limit: { resetsAt: null, loggedOut: true } }))?.agents[0]?.limit
    ).toEqual({ resetsAt: null, loggedOut: true })
    expect(parseGameState(stateWith({ limit: 'soon' }))?.agents[0]?.limit).toBeUndefined()
    expect(parseGameState(stateWith({}))?.agents[0]?.limit).toBeUndefined()
  })

  // Why (ORCA-907): a logged-out member waits on a person, not on a reset.
  it('shows a logged-out member as needing you', () => {
    const agent = parseGameState(stateWith({ limit: { resetsAt: null, loggedOut: true } }))
      ?.agents[0]
    expect(agent && memberPhaseOf(agent)).toBe('needs-you')
  })
})

describe('member account', () => {
  const account: GameMemberAccount = {
    provider: 'codex',
    id: 'acct_ana',
    email: 'ana.lopez@example.com'
  }

  it("keeps a member's account and drops a malformed one", () => {
    expect(parseGameState(stateWith({ account }))?.agents[0]?.account).toEqual(account)
    expect(
      parseGameState(stateWith({ account: { provider: 'codex', id: 'x' } }))?.agents[0]?.account
    ).toBeUndefined()
  })
})

describe('member host (ORCA-824)', () => {
  // Why: a member whose terminal is gone on its host must not read as a silent host (ORCA-790).
  it('keeps that the host answered and the member is gone', () => {
    expect(
      parseGameState(stateWith({ remote: { host: 'imac', stateKnown: false, gone: true } }))
        ?.agents[0]?.remote
    ).toEqual({ host: 'imac', stateKnown: false, gone: true })
  })

  it('keeps the paired host a member runs on and drops a malformed one', () => {
    expect(
      parseGameState(stateWith({ remote: { host: 'imac', stateKnown: false } }))?.agents[0]?.remote
    ).toEqual({ host: 'imac', stateKnown: false })
    expect(parseGameState(stateWith({ remote: { host: '' } }))?.agents[0]?.remote).toBeUndefined()
  })
})
