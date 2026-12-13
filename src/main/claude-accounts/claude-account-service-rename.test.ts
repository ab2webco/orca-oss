import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { restorePlatform, setPlatform } from './claude-account-service-test-harness'
import { createIsolatedTestProfilePath } from './claude-service-test-profile'

const CLAUDE_SERVICE_TEST_ROOT = createIsolatedTestProfilePath('orca-claude-service-rename-test')

vi.mock('electron', () => ({
  app: {
    getPath: () => CLAUDE_SERVICE_TEST_ROOT
  }
}))

const commandMocks = vi.hoisted(() => ({
  resolveClaudeCommand: vi.fn(() => 'claude'),
  resolveCliCommandOrNull: vi.fn(() => 'claude')
}))

vi.mock('../codex-cli/command', () => ({
  resolveClaudeCommand: commandMocks.resolveClaudeCommand,
  resolveCliCommandOrNull: commandMocks.resolveCliCommandOrNull
}))

// Why: the lab resolves the host `claude` binary through resolveHostClaudeCommand
// (shell-PATH hydration + resolveCliCommandOrNull); stub both so command tests do
// not spawn a real login shell.
vi.mock('../startup/hydrate-shell-path', () => ({
  hydrateShellPath: vi.fn(async () => ({ ok: false, segments: [], failureReason: 'disabled' })),
  mergePathSegments: vi.fn((segments: string[]) => segments)
}))

vi.mock('./keychain', () => ({
  deleteActiveClaudeKeychainCredentialsStrict: vi.fn(async () => {}),
  deleteManagedClaudeKeychainCredentials: vi.fn(async () => {}),
  readActiveClaudeKeychainCredentials: vi.fn(),
  readActiveClaudeKeychainCredentialsStrict: vi.fn(),
  readManagedClaudeKeychainCredentials: vi.fn(),
  writeActiveClaudeKeychainCredentials: vi.fn(async () => {}),
  writeManagedClaudeKeychainCredentials: vi.fn(async () => {})
}))

describe('ClaudeAccountService rename', () => {
  beforeEach(() => setPlatform('darwin'))
  afterEach(() => restorePlatform())

  it("shows the account under the user's name, and back under its email once cleared", async () => {
    let settings = {
      claudeManagedAccounts: [
        {
          id: 'account-1',
          email: 'me@example.com',
          managedAuthPath: '/accounts/account-1',
          authMethod: 'subscription-oauth',
          createdAt: 1,
          updatedAt: 1,
          lastAuthenticatedAt: 1
        }
      ],
      activeClaudeManagedAccountId: null
    }
    const store = {
      getSettings: vi.fn(() => settings),
      getAllWorktreeMeta: vi.fn(() => ({})),
      updateSettings: vi.fn((updates: Partial<typeof settings>) => {
        settings = { ...settings, ...updates }
        return settings
      })
    }
    const rateLimits = { getActiveClaudeSessionModel: vi.fn(() => null) }
    const { ClaudeAccountService } = await import('./service')
    const service = new ClaudeAccountService(
      store as never,
      rateLimits as never,
      {} as never,
      vi.fn()
    )

    const renamed = await service.renameAccount('account-1', '  Work  ')
    expect(renamed.accounts[0]).toMatchObject({ email: 'me@example.com', displayName: 'Work' })
    expect(settings.claudeManagedAccounts[0]).toMatchObject({ displayName: 'Work' })

    const cleared = await service.renameAccount('account-1', null)
    expect(cleared.accounts[0].displayName).toBeUndefined()
    await expect(service.renameAccount('gone', 'x')).rejects.toThrow('no longer exists')
  })
})
