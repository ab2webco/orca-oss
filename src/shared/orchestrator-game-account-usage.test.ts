import { describe, expect, it } from 'vitest'
import { gameAccountUsagesOf } from './orchestrator-game-account-usage'
import { pickGameMemberAccount } from './orchestrator-game-account-pick'
import type { AccountListEntry } from './managed-account-list-entries'
import type { GameAgent } from './orchestrator-game-state'

const entry = (id: string): AccountListEntry =>
  ({ provider: 'claude', id, email: `${id}@example.com`, runtime: 'host', quota: null }) as never

const STOPPED_AT = 1_000_000
const window = (usedPercent: number) => ({
  usedPercent,
  windowMinutes: 300,
  resetsAt: STOPPED_AT + 3_600_000,
  resetDescription: null
})
/** An account with a usage reading taken `at`, its 5h window at `used` percent. */
const read = (id: string, at: number, used = 20, status: 'ok' | 'error' = 'ok'): AccountListEntry =>
  ({
    ...entry(id),
    quota: { status, session: window(used), weekly: window(10), updatedAt: at, error: null }
  }) as never

const member = (
  ticket: string,
  accountId: string,
  limit?: GameAgent['limit'],
  hookAt?: number
): GameAgent =>
  ({
    paneKey: ticket,
    displayName: ticket,
    agentType: 'claude',
    state: 'idle',
    isLeader: false,
    isMember: true,
    account: { provider: 'claude', id: accountId, email: `${accountId}@example.com` },
    ...(limit ? { limit } : {}),
    ...(hookAt !== undefined ? { hookAt } : {})
  }) as GameAgent

describe('gameAccountUsagesOf', () => {
  it('marks an account stopped when one of its members stopped on a limit, with the latest reset', () => {
    const usages = gameAccountUsagesOf({
      entries: [entry('ana'), entry('cy')],
      provider: 'claude',
      agents: [
        member('CIN-1', 'ana', { resetsAt: 5 }),
        member('CIN-2', 'ana', { resetsAt: 9 }),
        member('CIN-3', 'cy')
      ]
    })
    expect(usages.map((one) => [one.email, one.stopped])).toEqual([
      ['ana@example.com', { resetsAt: 9 }],
      ['cy@example.com', undefined]
    ])
  })

  it('marks an account logged out when one of its members says it must log in again (ORCA-907)', () => {
    const usages = gameAccountUsagesOf({
      entries: [entry('ana')],
      provider: 'claude',
      agents: [
        member('CIN-1', 'ana', { resetsAt: 9 }),
        member('CIN-2', 'ana', { resetsAt: null, loggedOut: true })
      ]
    })
    expect(usages[0]?.stopped).toEqual({ resetsAt: null, loggedOut: true })
  })

  it('marks a host-held token the models check verified, and nothing else (ORCA-1506)', () => {
    const checked = (id: string, state: 'verified' | 'rejected', longLivedToken = true) =>
      ({
        ...entry(id),
        longLivedToken,
        auth: { accountId: id, state: 'unverified', token: { state, checkedAt: STOPPED_AT } }
      }) as never
    const usages = gameAccountUsagesOf({
      entries: [
        checked('ok', 'verified'),
        checked('bad', 'rejected'),
        checked('cleared', 'verified', false),
        { ...entry('old'), longLivedToken: true } as never
      ],
      provider: 'claude',
      agents: []
    })
    expect(usages.map((one) => [one.id, one.tokenVerified ?? false])).toEqual([
      ['ok', true],
      ['bad', false],
      ['cleared', false],
      ['old', false]
    ])
  })

  it('keeps only the accounts the project allows, by email or id', () => {
    const usages = gameAccountUsagesOf({
      entries: [entry('ana'), entry('cy'), entry('dee')],
      provider: 'claude',
      agents: [],
      allowed: ['ANA@example.com', 'dee']
    })
    expect(usages.map((one) => one.id)).toEqual(['ana', 'dee'])
  })

  // Why (ORCA-1487): one idle member that stopped on a limit kept its account out of `auto` forever.
  it('lets auto pick an account again once it is logged back in after its member stopped', () => {
    const loggedOut = member('CIN-1', 'ana', { resetsAt: null, loggedOut: true }, STOPPED_AT)
    const pickOf = (ana: AccountListEntry) =>
      pickGameMemberAccount(
        gameAccountUsagesOf({ entries: [ana], provider: 'claude', agents: [loggedOut] }),
        STOPPED_AT + 1
      )
    expect(pickOf(read('ana', STOPPED_AT + 1))).toEqual(
      expect.objectContaining({ kind: 'account', account: expect.objectContaining({ id: 'ana' }) })
    )
    const verified = {
      ...entry('ana'),
      auth: { accountId: 'ana', state: 'authenticated', checkedAt: STOPPED_AT + 1 }
    } as never
    expect(
      gameAccountUsagesOf({ entries: [verified], provider: 'claude', agents: [loggedOut] })[0]
        ?.stopped
    ).toBeUndefined()
    // Why kept: a reading from before the stop, or one that fails, proves no new login.
    expect(pickOf(read('ana', STOPPED_AT - 1))).toEqual({ kind: 'limited', resetsAt: null })
    expect(pickOf(read('ana', STOPPED_AT + 1, 20, 'error'))).toEqual({
      kind: 'limited',
      resetsAt: null
    })
  })

  it('lets auto pick an account again once a reading after the stop shows its quota back', () => {
    const usagesOf = (ana: AccountListEntry, limit: GameAgent['limit']) =>
      gameAccountUsagesOf({
        entries: [ana],
        provider: 'claude',
        agents: [member('CIN-1', 'ana', limit, STOPPED_AT)]
      })
    expect(usagesOf(read('ana', STOPPED_AT + 1), { resetsAt: null })[0]?.stopped).toBeUndefined()
    expect(
      usagesOf(read('ana', STOPPED_AT + 1), { resetsAt: STOPPED_AT + 9_000_000 })[0]?.stopped
    ).toBeUndefined()
    expect(usagesOf(read('ana', STOPPED_AT + 1, 100), { resetsAt: null })[0]?.stopped).toEqual({
      resetsAt: null
    })
    expect(usagesOf(read('ana', STOPPED_AT - 1), { resetsAt: null })[0]?.stopped).toEqual({
      resetsAt: null
    })
    // Why kept: the 5h and 7d readings never count a spend cap (ORCA-896).
    expect(
      usagesOf(read('ana', STOPPED_AT + 1), { resetsAt: null, spend: true } as never)[0]?.stopped
    ).toEqual({ resetsAt: null })
  })
})
