import { describe, expect, it } from 'vitest'
import type { ClaudeManagedAccount } from '../../shared/managed-account-types'
import {
  isClaudeMachineWideSlotUnusedByOrca,
  type ClaudeLegacySlotUseSettings
} from './claude-legacy-keychain-slot-use'

function account(id: string, overrides: Partial<ClaudeManagedAccount> = {}): ClaudeManagedAccount {
  return {
    id,
    email: `${id}@example.test`,
    managedAuthPath: `/vault/${id}`,
    managedAuthRuntime: 'host',
    authMethod: 'subscription-oauth',
    longLivedTokenSetAt: 1_700_000_000_000,
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1,
    ...overrides
  }
}

function settings(
  accounts: ClaudeManagedAccount[],
  hostAccountId: string | null
): ClaudeLegacySlotUseSettings {
  return {
    claudeManagedAccounts: accounts,
    activeClaudeManagedAccountId: hostAccountId,
    activeClaudeManagedAccountIdsByRuntime: { host: hostAccountId, wsl: {} }
  }
}

describe('isClaudeMachineWideSlotUnusedByOrca', () => {
  it('is true when every account launches on a long-lived token and one is selected', () => {
    const accounts = [account('a'), account('b'), account('c', { tokenOnly: true })]
    expect(isClaudeMachineWideSlotUnusedByOrca(settings(accounts, 'a'))).toBe(true)
  })

  // Why: the owner uses only long-lived tokens; a System default selection must not bring back a
  // dialog asking for a /login nobody needs (ORCA-1680).
  it('is true while the host selection is the system default login', () => {
    expect(isClaudeMachineWideSlotUnusedByOrca(settings([account('a')], null))).toBe(true)
  })

  it('is false when one account still launches on its stored login', () => {
    const accounts = [account('a'), account('b', { longLivedTokenSetAt: null })]
    expect(isClaudeMachineWideSlotUnusedByOrca(settings(accounts, 'a'))).toBe(false)
  })

  it('is false with no managed accounts', () => {
    expect(isClaudeMachineWideSlotUnusedByOrca(settings([], null))).toBe(false)
  })

  it('is true when the selection names an account that no longer exists', () => {
    expect(isClaudeMachineWideSlotUnusedByOrca(settings([account('a')], 'gone'))).toBe(true)
  })

  it('is true when a custom-endpoint account sits beside long-lived-token accounts', () => {
    const endpoint = account('glm', { authMethod: 'custom-endpoint', longLivedTokenSetAt: null })
    const accounts = [account('a'), account('b'), account('c'), account('d'), endpoint]
    expect(isClaudeMachineWideSlotUnusedByOrca(settings(accounts, 'a'))).toBe(true)
    expect(isClaudeMachineWideSlotUnusedByOrca(settings(accounts, 'glm'))).toBe(true)
  })

  it('hides the dialog for that same set of accounts while nothing is selected', () => {
    const endpoint = account('glm', { authMethod: 'custom-endpoint', longLivedTokenSetAt: null })
    const accounts = [account('a'), account('b'), account('c'), account('d'), endpoint]
    expect(isClaudeMachineWideSlotUnusedByOrca(settings(accounts, null))).toBe(true)
  })
})
