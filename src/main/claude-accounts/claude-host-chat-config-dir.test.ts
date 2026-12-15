import { describe, expect, it } from 'vitest'
import type { ClaudeManagedAccount } from '../../shared/managed-account-types'
import { hostClaudeChatConfigDir } from './claude-host-chat-config-dir'

function account(id: string, extra: Partial<ClaudeManagedAccount> = {}): ClaudeManagedAccount {
  return {
    id,
    email: `${id}@example.com`,
    managedAuthPath: `/vaults/${id}/auth`,
    ...extra
  } as ClaudeManagedAccount
}

function settings(
  accounts: ClaudeManagedAccount[],
  activeId: string | null = null
): Parameters<typeof hostClaudeChatConfigDir>[0] {
  return {
    claudeManagedAccounts: accounts,
    activeClaudeManagedAccountId: activeId,
    activeClaudeManagedAccountIdsByRuntime: {}
  } as Parameters<typeof hostClaudeChatConfigDir>[0]
}

const home = () => '/home/.claude'

describe('hostClaudeChatConfigDir', () => {
  it("uses a pinned account's vault", () => {
    expect(hostClaudeChatConfigDir(settings([account('a')]), 'a', home)).toBe('/vaults/a/auth')
  })

  it('has no dir for a pin this host cannot launch', () => {
    const wsl = account('w', { managedAuthRuntime: 'wsl' })
    expect(hostClaudeChatConfigDir(settings([wsl]), 'gone', home)).toBeNull()
    expect(hostClaudeChatConfigDir(settings([wsl]), 'w', home)).toBeNull()
  })

  it('uses the shared runtime dir with no pin', () => {
    expect(hostClaudeChatConfigDir(settings([account('a')], 'a'), null, home)).toBe('/home/.claude')
  })

  it("uses a long-lived-token default's vault with no pin, as its launch does", () => {
    const tokenOnly = account('t', { tokenOnly: true })
    expect(hostClaudeChatConfigDir(settings([tokenOnly], 't'), null, home)).toBe('/vaults/t/auth')
  })
})
