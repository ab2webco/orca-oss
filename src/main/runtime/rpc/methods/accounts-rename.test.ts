import { describe, expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { isStreamingMethod } from '../core'
import { ACCOUNT_RENAME_METHODS } from './accounts-rename'

function method(name: string) {
  const found = ACCOUNT_RENAME_METHODS.find((m) => m.name === name)
  if (!found || isStreamingMethod(found)) {
    throw new Error(`${name} must be a request method`)
  }
  return found
}

describe('accounts.renameClaude and accounts.renameCodex', () => {
  it("renames the host's account for its agent, and clears a name with null", async () => {
    const renameManagedAccount = vi.fn().mockResolvedValue({ accounts: [] })
    const runtime = { renameManagedAccount } as unknown as OrcaRuntimeService

    await method('accounts.renameClaude').handler(
      { accountId: 'acc-1', displayName: 'Work' },
      { runtime }
    )
    await method('accounts.renameCodex').handler(
      { accountId: 'acc-2', displayName: null },
      { runtime }
    )

    expect(renameManagedAccount).toHaveBeenNthCalledWith(1, 'claude', 'acc-1', 'Work')
    expect(renameManagedAccount).toHaveBeenNthCalledWith(2, 'codex', 'acc-2', null)
  })

  it('refuses a request that names no account', () => {
    expect(method('accounts.renameClaude').params?.safeParse({ displayName: 'x' }).success).toBe(
      false
    )
  })
})
