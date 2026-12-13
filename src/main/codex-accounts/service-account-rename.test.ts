import { describe, expect, it, vi } from 'vitest'
import {
  createRateLimits,
  createRuntimeHome,
  createSettings,
  createStore,
  registerCodexAccountsTestHomes,
  testState
} from './service-test-harness'

vi.mock('electron', () => ({
  app: {
    getPath: () => testState.userDataDir
  }
}))

vi.mock('node:os', async () => {
  const actual = await vi.importActual<typeof import('node:os')>('node:os') // eslint-disable-line @typescript-eslint/consistent-type-imports -- vi.importActual requires inline import()
  return {
    ...actual,
    homedir: () => testState.fakeHomeDir
  }
})

describe('CodexAccountService rename', () => {
  registerCodexAccountsTestHomes()

  it("shows the account under the user's name, and back under its email once cleared", async () => {
    const store = createStore(
      createSettings({
        codexManagedAccounts: [
          {
            id: 'codex-1',
            email: 'me@example.com',
            managedHomePath: `${testState.userDataDir}/codex-accounts/codex-1/home`,
            createdAt: 1,
            updatedAt: 1,
            lastAuthenticatedAt: 1
          }
        ]
      })
    )
    const { CodexAccountService } = await import('./service')
    const service = new CodexAccountService(
      store as never,
      createRateLimits() as never,
      createRuntimeHome() as never
    )

    const renamed = await service.renameAccount('codex-1', 'Team')
    expect(renamed.accounts[0]).toMatchObject({ email: 'me@example.com', displayName: 'Team' })

    const cleared = await service.renameAccount('codex-1', '')
    expect(cleared.accounts[0].displayName).toBeUndefined()
  })
})
