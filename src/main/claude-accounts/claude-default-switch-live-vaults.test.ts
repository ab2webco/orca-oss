import {
  cleanupRuntimeAuthTestState,
  createClaudeAccount,
  createClaudeCredentialsJson,
  createElectronMock,
  createKeychainMock,
  createManagedClaudeAuth,
  createOauthRefreshMock,
  createSettings,
  createStore,
  expectedRuntimeConfigDir,
  readManagedCredentialsForTest,
  resetRuntimeAuthTestState,
  setPlatform,
  testState
} from './runtime-auth-service-test-harness'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ClaudeManagedAccount } from '../../shared/managed-account-types'

vi.mock('electron', () => createElectronMock())
vi.mock('./oauth-refresh', () => createOauthRefreshMock())
vi.mock('./keychain', () => createKeychainMock())
vi.mock('node:os', async () => {
  const actual = await vi.importActual<typeof import('node:os')>('node:os') // eslint-disable-line @typescript-eslint/consistent-type-imports -- vi.importActual requires inline import()
  return { ...actual, homedir: () => testState.fakeHomeDir }
})
vi.mock('../codex-cli/command', () => ({
  resolveClaudeCommand: vi.fn(() => 'claude'),
  resolveCliCommandOrNull: vi.fn(() => 'claude')
}))
vi.mock('../startup/hydrate-shell-path', () => ({
  hydrateShellPath: vi.fn(async () => ({ ok: false, segments: [], failureReason: 'disabled' })),
  mergePathSegments: vi.fn((segments: string[]) => segments)
}))

const VAULT_TOKEN = 'sk-ant-oat01-ORCA1593-vault-token'
const VAULT_PTY = 'repo-1::/work/member-vault@@pane-1'
const SHARED_PTY = 'repo-1::/work/plain-shell@@pane-1'

type Fixture = {
  settings: ReturnType<typeof createSettings>
  outgoingAuthPath: string
  incomingAuthPath: string
  incomingCredentials: string
}

// account-1 is the current default; account-2 is the one being picked.
function createFixture(incoming: Partial<ClaudeManagedAccount>): Fixture {
  const incomingCredentials = createClaudeCredentialsJson('two@example.com', 'token-two')
  const outgoingAuthPath = createManagedClaudeAuth(
    testState.userDataDir,
    'account-1',
    createClaudeCredentialsJson('one@example.com', 'token-one')
  )
  const incomingAuthPath = createManagedClaudeAuth(
    testState.userDataDir,
    'account-2',
    incomingCredentials
  )
  writeFileSync(
    join(incomingAuthPath, 'settings.json'),
    `${JSON.stringify({ env: { CLAUDE_CODE_OAUTH_TOKEN: VAULT_TOKEN } }, null, 2)}\n`,
    'utf-8'
  )
  const settings = createSettings({
    claudeManagedAccounts: [
      createClaudeAccount('account-1', outgoingAuthPath, { email: 'one@example.com' }),
      createClaudeAccount('account-2', incomingAuthPath, { email: 'two@example.com', ...incoming })
    ],
    activeClaudeManagedAccountId: 'account-1',
    activeClaudeManagedAccountIdsByRuntime: { host: 'account-1', wsl: {} }
  })
  return { settings, outgoingAuthPath, incomingAuthPath, incomingCredentials }
}

async function createServices(fixture: Fixture) {
  const store = createStore(fixture.settings)
  const { ClaudeRuntimeAuthService } = await import('./runtime-auth-service')
  const { ClaudeAccountService } = await import('./service')
  const runtimeAuth = new ClaudeRuntimeAuthService(store as never)
  await runtimeAuth.syncForCurrentSelection()
  const rateLimits = {
    refreshForClaudeAccountChange: vi.fn(async () => ({ accounts: [], activeAccountId: null })),
    getActiveClaudeSessionModel: vi.fn(() => null)
  }
  const service = new ClaudeAccountService(store as never, rateLimits as never, runtimeAuth)
  const gate = await import('./live-pty-gate')
  return { store, service, runtimeAuth, gate }
}

function runtimeCredentialsPath(): string {
  return join(expectedRuntimeConfigDir(), '.credentials.json')
}

// ORCA-1593: picking a default rewrites only the shared ~/.claude login. A vault terminal on its
// long-lived token never reads that login or refreshes its chain, so it must not block the switch.
describe('switching the default Claude account while its terminals are live', () => {
  beforeEach(() => {
    resetRuntimeAuthTestState()
    setPlatform('linux')
  })

  afterEach(() => {
    cleanupRuntimeAuthTestState()
  })

  it('switches when the account is live only in vault terminals on a long-lived token', async () => {
    const fixture = createFixture({ longLivedTokenSetAt: null })
    const { service, store, gate } = await createServices(fixture)
    const vaultSettingsPath = join(fixture.incomingAuthPath, 'settings.json')
    const vaultSettingsBefore = readFileSync(vaultSettingsPath, 'utf-8')

    gate.markInjectedClaudePtySpawned(VAULT_PTY, 'account-2')
    try {
      // Without the token the vault terminal holds the refresh chain, so the switch is refused.
      await expect(service.selectAccount('account-2')).rejects.toThrow(
        'in use by an assigned worktree ("member-vault")'
      )
      expect(store.getSettings().activeClaudeManagedAccountIdsByRuntime?.host).toBe('account-1')

      store.updateSettings({
        claudeManagedAccounts: store
          .getSettings()
          .claudeManagedAccounts.map((account) =>
            account.id === 'account-2' ? { ...account, longLivedTokenSetAt: 10 } : account
          )
      })
      await service.selectAccount('account-2')

      expect(store.getSettings().activeClaudeManagedAccountIdsByRuntime?.host).toBe('account-2')
      expect(readFileSync(runtimeCredentialsPath(), 'utf-8')).toBe(fixture.incomingCredentials)
      expect(gate.getLiveInjectedClaudePtyAccountId(VAULT_PTY)).toBe('account-2')
      expect(readFileSync(vaultSettingsPath, 'utf-8')).toBe(vaultSettingsBefore)
      expect(readManagedCredentialsForTest('account-2', fixture.incomingAuthPath)).toBe(
        fixture.incomingCredentials
      )
    } finally {
      gate.markClaudePtyExited(VAULT_PTY)
    }
  })

  it('still reads back the outgoing account refresh from a shared-login terminal', async () => {
    const fixture = createFixture({ longLivedTokenSetAt: 10 })
    const { service, gate } = await createServices(fixture)
    const outgoingRefreshed = createClaudeCredentialsJson('one@example.com', 'token-one-refreshed')

    gate.markClaudePtySpawned(SHARED_PTY, 'account-1')
    gate.markInjectedClaudePtySpawned(VAULT_PTY, 'account-2')
    try {
      writeFileSync(runtimeCredentialsPath(), outgoingRefreshed, 'utf-8')
      await service.selectAccount('account-2')

      expect(readManagedCredentialsForTest('account-1', fixture.outgoingAuthPath)).toBe(
        outgoingRefreshed
      )
      expect(readFileSync(runtimeCredentialsPath(), 'utf-8')).toBe(fixture.incomingCredentials)
    } finally {
      gate.markClaudePtyExited(VAULT_PTY)
      gate.markClaudePtyExited(SHARED_PTY)
    }
  })

  it('refuses for a terminal on the shared login and names only that terminal', async () => {
    const fixture = createFixture({ longLivedTokenSetAt: 10 })
    const { service, store, gate } = await createServices(fixture)

    gate.markInjectedClaudePtySpawned(VAULT_PTY, 'account-2')
    gate.markClaudePtySpawned(SHARED_PTY, 'account-2')
    try {
      const error = await service.selectAccount('account-2').then(
        () => null,
        (rejection: Error) => rejection
      )
      expect(error?.message).toContain('in use by an assigned worktree ("plain-shell")')
      expect(error?.message).not.toContain('member-vault')
      expect(store.getSettings().activeClaudeManagedAccountIdsByRuntime?.host).toBe('account-1')
      expect(gate.getLiveInjectedClaudePtyAccountId(VAULT_PTY)).toBe('account-2')
    } finally {
      gate.markClaudePtyExited(SHARED_PTY)
      gate.markClaudePtyExited(VAULT_PTY)
    }
  })

  // ORCA-1599: a plain launch on a long-lived-token default runs on its vault, beside the others.
  it('launches a plain terminal on the new default while its vault terminals run', async () => {
    const fixture = createFixture({ longLivedTokenSetAt: 10 })
    const { service, runtimeAuth, gate } = await createServices(fixture)

    gate.markInjectedClaudePtySpawned(VAULT_PTY, 'account-2')
    try {
      await service.selectAccount('account-2')
      const preparation = await runtimeAuth.prepareForClaudeLaunch(undefined, {
        reservePtyAccount: true
      })
      expect(preparation.injectedAccountId).toBe('account-2')
      expect(preparation.configDir).toBe(fixture.incomingAuthPath)
      gate.releaseInjectedClaudeAccountLaunch(preparation.injectedAccountReservationId)
    } finally {
      gate.markClaudePtyExited(VAULT_PTY)
    }
  })

  it('launches a vault terminal on a long-lived token while a shared terminal runs that account', async () => {
    const fixture = createFixture({ longLivedTokenSetAt: 10 })
    const { runtimeAuth, gate } = await createServices(fixture)

    gate.markClaudePtySpawned(SHARED_PTY, 'account-2')
    try {
      const preparation = await runtimeAuth.prepareForClaudeLaunch(
        { runtime: 'host', overrideAccountId: 'account-2' },
        { reservePtyAccount: true }
      )
      expect(preparation.injectedAccountId).toBe('account-2')
      gate.releaseInjectedClaudeAccountLaunch(preparation.injectedAccountReservationId)
    } finally {
      gate.markClaudePtyExited(SHARED_PTY)
    }
  })
})
