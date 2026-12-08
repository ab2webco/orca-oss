import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
  resetRuntimeAuthTestState,
  setPlatform,
  testState
} from './runtime-auth-service-test-harness'

vi.mock('electron', () => createElectronMock())

vi.mock('./oauth-refresh', () => createOauthRefreshMock())

vi.mock('node:os', async () => {
  const actual = await vi.importActual<typeof import('node:os')>('node:os') // eslint-disable-line @typescript-eslint/consistent-type-imports -- vi.importActual requires inline import()
  return {
    ...actual,
    homedir: () => testState.fakeHomeDir
  }
})

vi.mock('./keychain', () => createKeychainMock())

// Settings shaped as the account service writes them: the per-runtime selection
// beside the legacy field, which is what a real install carries (ORCA-1039 N2).
function selectHostAccount(accountId: string) {
  return {
    activeClaudeManagedAccountId: accountId,
    activeClaudeManagedAccountIdsByRuntime: { host: accountId, wsl: {} }
  }
}

function writeSystemLogin(): string {
  const systemCredentials = createClaudeCredentialsJson('system@example.com', 'system')
  writeFileSync(
    join(testState.fakeHomeDir, '.claude', '.credentials.json'),
    systemCredentials,
    'utf-8'
  )
  testState.scopedKeychainCredentials = systemCredentials
  testState.legacyKeychainCredentials = systemCredentials
  return systemCredentials
}

describe('ClaudeRuntimeAuthService launch on an unusable selected account', () => {
  beforeEach(() => {
    resetRuntimeAuthTestState()
  })

  afterEach(() => {
    cleanupRuntimeAuthTestState()
  })

  it('launches on the system login under its own name when the managed credentials are corrupt', async () => {
    const systemCredentials = writeSystemLogin()
    const managedAuthPath = createManagedClaudeAuth(testState.userDataDir, 'account-1', '{not-json')
    const store = createStore(
      createSettings({
        claudeManagedAccounts: [createClaudeAccount('account-1', managedAuthPath)],
        ...selectHostAccount('account-1')
      })
    )

    const { ClaudeRuntimeAuthService } = await import('./runtime-auth-service')
    const { getSelectedClaudeAccountIdForTarget } = await import('./runtime-selection')
    const service = new ClaudeRuntimeAuthService(store as never)
    const preparation = await service.prepareForClaudeLaunch()

    expect(readFileSync(join(testState.fakeHomeDir, '.claude', '.credentials.json'), 'utf-8')).toBe(
      systemCredentials
    )
    expect(preparation.provenance).toBe('system')
    expect(preparation.stripAuthEnv).toBe(false)
    expect(preparation.sharedAccountId).toBeNull()
    expect(getSelectedClaudeAccountIdForTarget(store.getSettings())).toBeNull()
    expect(store.getSettings().activeClaudeManagedAccountIdsByRuntime?.host).toBeNull()
  })

  it('launches on the system login under its own name when the managed auth path is not Orca-owned', async () => {
    const systemCredentials = writeSystemLogin()
    const unownedAuthPath = join(testState.fakeHomeDir, 'unowned-claude-auth')
    mkdirSync(unownedAuthPath, { recursive: true })
    writeFileSync(
      join(unownedAuthPath, '.credentials.json'),
      createClaudeCredentialsJson('user@example.com', 'managed'),
      'utf-8'
    )
    const store = createStore(
      createSettings({
        claudeManagedAccounts: [createClaudeAccount('account-1', unownedAuthPath)],
        ...selectHostAccount('account-1')
      })
    )

    const { ClaudeRuntimeAuthService } = await import('./runtime-auth-service')
    const { getSelectedClaudeAccountIdForTarget } = await import('./runtime-selection')
    const service = new ClaudeRuntimeAuthService(store as never)
    const preparation = await service.prepareForClaudeLaunch()

    expect(readFileSync(join(testState.fakeHomeDir, '.claude', '.credentials.json'), 'utf-8')).toBe(
      systemCredentials
    )
    expect(preparation.provenance).toBe('system')
    expect(preparation.stripAuthEnv).toBe(false)
    expect(preparation.sharedAccountId).toBeNull()
    expect(getSelectedClaudeAccountIdForTarget(store.getSettings())).toBeNull()
  })

  it('spawns the launched pane against the reservation it returns when the sync drops the account', async () => {
    writeSystemLogin()
    const managedAuthPath = createManagedClaudeAuth(testState.userDataDir, 'account-1', '{not-json')
    const store = createStore(
      createSettings({
        claudeManagedAccounts: [createClaudeAccount('account-1', managedAuthPath)],
        ...selectHostAccount('account-1')
      })
    )

    const { ClaudeRuntimeAuthService } = await import('./runtime-auth-service')
    const { markClaudePtySpawned, markClaudePtyExited } = await import('./live-pty-gate')
    const service = new ClaudeRuntimeAuthService(store as never)
    const preparation = await service.prepareForClaudeLaunch(undefined, {
      reservePtyAccount: true
    })

    expect(preparation.sharedAccountId).toBeNull()
    expect(() =>
      markClaudePtySpawned(
        'pty-unusable-1',
        preparation.sharedAccountId ?? null,
        preparation.sharedAccountReservationId
      )
    ).not.toThrow()
    markClaudePtyExited('pty-unusable-1')
  })

  it('keeps the selection and launches this pane on the system login when the Keychain read fails', async () => {
    const systemCredentials = writeSystemLogin()
    const managedAuthPath = createManagedClaudeAuth(
      testState.userDataDir,
      'account-1',
      createClaudeCredentialsJson('user@example.com', 'managed')
    )
    const store = createStore(
      createSettings({
        claudeManagedAccounts: [createClaudeAccount('account-1', managedAuthPath)],
        ...selectHostAccount('account-1')
      })
    )
    const keychain = await import('./keychain')
    vi.mocked(keychain.readManagedClaudeKeychainCredentials).mockRejectedValue(
      new Error('security: User interaction is not allowed.')
    )

    const { ClaudeRuntimeAuthService } = await import('./runtime-auth-service')
    const { getSelectedClaudeAccountIdForTarget } = await import('./runtime-selection')
    const { markClaudePtySpawned, markClaudePtyExited } = await import('./live-pty-gate')
    const service = new ClaudeRuntimeAuthService(store as never)
    const preparation = await service.prepareForClaudeLaunch(undefined, {
      reservePtyAccount: true
    })

    expect(readFileSync(join(testState.fakeHomeDir, '.claude', '.credentials.json'), 'utf-8')).toBe(
      systemCredentials
    )
    expect(preparation.provenance).toBe('system')
    expect(preparation.sharedAccountId).toBeNull()
    expect(getSelectedClaudeAccountIdForTarget(store.getSettings())).toBe('account-1')
    expect(() =>
      markClaudePtySpawned(
        'pty-transient-1',
        preparation.sharedAccountId ?? null,
        preparation.sharedAccountReservationId
      )
    ).not.toThrow()
    markClaudePtyExited('pty-transient-1')
  })

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
    'keeps the selection when the credentials file cannot be read on Linux',
    async () => {
      setPlatform('linux')
      writeSystemLogin()
      const managedAuthPath = createManagedClaudeAuth(
        testState.userDataDir,
        'account-1',
        createClaudeCredentialsJson('user@example.com', 'managed')
      )
      chmodSync(join(managedAuthPath, '.credentials.json'), 0o000)
      const store = createStore(
        createSettings({
          claudeManagedAccounts: [createClaudeAccount('account-1', managedAuthPath)],
          ...selectHostAccount('account-1')
        })
      )

      const { ClaudeRuntimeAuthService } = await import('./runtime-auth-service')
      const { getSelectedClaudeAccountIdForTarget } = await import('./runtime-selection')
      const service = new ClaudeRuntimeAuthService(store as never)
      try {
        const preparation = await service.prepareForClaudeLaunch()
        expect(preparation.provenance).toBe('system')
        expect(preparation.sharedAccountId).toBeNull()
        expect(getSelectedClaudeAccountIdForTarget(store.getSettings())).toBe('account-1')
      } finally {
        chmodSync(join(managedAuthPath, '.credentials.json'), 0o600)
      }
    }
  )
})
