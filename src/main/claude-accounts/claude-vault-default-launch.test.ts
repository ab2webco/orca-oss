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
  resetRuntimeAuthTestState,
  setPlatform,
  testState
} from './runtime-auth-service-test-harness'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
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

const EXPIRED_SHARED_LOGIN = createClaudeCredentialsJson('shared@example.com', 'expired-shared')

function writeVaultToken(managedAuthPath: string, token: string): void {
  writeFileSync(
    join(managedAuthPath, 'settings.json'),
    `${JSON.stringify({ env: { CLAUDE_CODE_OAUTH_TOKEN: token } }, null, 2)}\n`,
    'utf-8'
  )
}

// A vault added from a token: an ownership marker and the token, no stored login.
function createTokenOnlyAccount(id: string): ClaudeManagedAccount {
  const managedAuthPath = join(testState.userDataDir, 'claude-accounts', id, 'auth')
  mkdirSync(managedAuthPath, { recursive: true })
  writeFileSync(join(managedAuthPath, '.orca-managed-claude-auth'), `${id}\n`, 'utf-8')
  writeVaultToken(managedAuthPath, `sk-ant-oat01-${id}`)
  return createClaudeAccount(id, managedAuthPath, {
    email: `${id}@example.com`,
    tokenOnly: true,
    longLivedTokenSetAt: 10
  })
}

function createOauthAccount(id: string, withToken: boolean): ClaudeManagedAccount {
  const managedAuthPath = createManagedClaudeAuth(
    testState.userDataDir,
    id,
    createClaudeCredentialsJson(`${id}@example.com`, `login-${id}`)
  )
  if (withToken) {
    writeVaultToken(managedAuthPath, `sk-ant-oat01-${id}`)
  }
  return createClaudeAccount(id, managedAuthPath, {
    email: `${id}@example.com`,
    longLivedTokenSetAt: withToken ? 10 : null
  })
}

/** Every file under the shared ~/.claude with its contents, so any write shows up. */
function readSharedClaudeHome(): Record<string, string> {
  const root = expectedRuntimeConfigDir()
  const files: Record<string, string> = {}
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry)
      if (statSync(path).isDirectory()) {
        walk(path)
      } else {
        files[relative(root, path)] = readFileSync(path, 'utf-8')
      }
    }
  }
  walk(root)
  return files
}

async function createServices(accounts: ClaudeManagedAccount[], activeId: string | null = null) {
  writeFileSync(join(expectedRuntimeConfigDir(), '.credentials.json'), EXPIRED_SHARED_LOGIN)
  const store = createStore(
    createSettings({
      claudeManagedAccounts: accounts,
      activeClaudeManagedAccountId: activeId,
      activeClaudeManagedAccountIdsByRuntime: { host: activeId, wsl: {} }
    })
  )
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
  return { store, service, runtimeAuth, gate, ClaudeRuntimeAuthService }
}

// ORCA-1599: a default with a long-lived token launches plain terminals on its vault, as a
// pinned launch does, instead of the shared ~/.claude login that had expired on those hosts.
describe('a long-lived-token account as the host default', () => {
  beforeEach(() => {
    resetRuntimeAuthTestState()
    setPlatform('linux')
  })

  afterEach(() => {
    cleanupRuntimeAuthTestState()
  })

  it('accepts a token-only default and launches plain terminals on its vault without writing ~/.claude', async () => {
    const tokenA = createTokenOnlyAccount('token-a')
    const tokenB = createTokenOnlyAccount('token-b')
    const { service, store, runtimeAuth, gate, ClaudeRuntimeAuthService } = await createServices([
      tokenA,
      tokenB
    ])
    const sharedHomeBefore = readSharedClaudeHome()

    const snapshot = await service.selectAccount('token-a')
    expect(snapshot.activeAccountId).toBe('token-a')

    expect(runtimeAuth.hasInjectedAccountOverride()).toBe(true)
    const preparation = await runtimeAuth.prepareForClaudeLaunch(undefined, {
      reservePtyAccount: true
    })
    gate.releaseInjectedClaudeAccountLaunch(preparation.injectedAccountReservationId)
    expect(preparation.injectedAccountId).toBe('token-a')
    expect(preparation.configDir).toBe(tokenA.managedAuthPath)
    expect(preparation.envPatch).toEqual({ CLAUDE_CONFIG_DIR: tokenA.managedAuthPath })
    expect(preparation.sharedAccountReservationId).toBeUndefined()

    // A restart syncs the persisted default again; it must still leave the shared home alone.
    await new ClaudeRuntimeAuthService(store as never).syncForCurrentSelection()
    await service.selectAccount('token-b')
    await service.selectAccount(null)
    expect(readSharedClaudeHome()).toEqual(sharedHomeBefore)
  })

  it("reads a token-only default's usage from its vault, not the shared login", async () => {
    const tokenA = createTokenOnlyAccount('token-a')
    const { runtimeAuth } = await createServices([tokenA], 'token-a')

    const preparation = await runtimeAuth.prepareForRateLimitFetch()

    expect(preparation.configDir).toBe(tokenA.managedAuthPath)
    expect(preparation.envPatch).toEqual({ CLAUDE_CONFIG_DIR: tokenA.managedAuthPath })
    expect(preparation.provenance).toBe('managed:token-a:vault-default')
  })

  it('launches an OAuth default with a token on its vault and still copies its login to ~/.claude', async () => {
    const oauthToken = createOauthAccount('oauth-token', true)
    const { service, runtimeAuth, gate } = await createServices([oauthToken])

    await service.selectAccount('oauth-token')
    const preparation = await runtimeAuth.prepareForClaudeLaunch(undefined, {
      reservePtyAccount: true
    })
    gate.releaseInjectedClaudeAccountLaunch(preparation.injectedAccountReservationId)

    expect(preparation.injectedAccountId).toBe('oauth-token')
    expect(preparation.configDir).toBe(oauthToken.managedAuthPath)
    // ORCA-1593 kept: a claude started outside Orca still runs on the default's login.
    expect(readFileSync(join(expectedRuntimeConfigDir(), '.credentials.json'), 'utf-8')).toBe(
      readFileSync(join(oauthToken.managedAuthPath, '.credentials.json'), 'utf-8')
    )
  })

  it('keeps a default with no token on the shared login', async () => {
    const plain = createOauthAccount('oauth-plain', false)
    const { service, runtimeAuth, gate } = await createServices([plain])

    await service.selectAccount('oauth-plain')
    expect(runtimeAuth.hasInjectedAccountOverride()).toBe(false)
    const preparation = await runtimeAuth.prepareForClaudeLaunch(undefined, {
      reservePtyAccount: true
    })
    gate.releaseSharedClaudeAccountLaunch(preparation.sharedAccountReservationId)

    expect(preparation.injectedAccountId).toBeUndefined()
    expect(preparation.configDir).toBe(expectedRuntimeConfigDir())
    expect(preparation.sharedAccountId).toBe('oauth-plain')
  })

  it('restores the system login when the default moves from a shared login to a token-only account', async () => {
    const plain = createOauthAccount('oauth-plain', false)
    const tokenA = createTokenOnlyAccount('token-a')
    const { service } = await createServices([plain, tokenA])
    const credentialsPath = join(expectedRuntimeConfigDir(), '.credentials.json')

    await service.selectAccount('oauth-plain')
    expect(readFileSync(credentialsPath, 'utf-8')).not.toBe(EXPIRED_SHARED_LOGIN)
    await service.selectAccount('token-a')

    expect(readFileSync(credentialsPath, 'utf-8')).toBe(EXPIRED_SHARED_LOGIN)
  })

  it("lets a worktree's pinned account win over the vault default", async () => {
    const plain = createOauthAccount('oauth-plain', false)
    const tokenA = createTokenOnlyAccount('token-a')
    const { runtimeAuth, gate } = await createServices([plain, tokenA], 'token-a')

    const preparation = await runtimeAuth.prepareForClaudeLaunch(
      { runtime: 'host', overrideAccountId: 'oauth-plain' },
      { reservePtyAccount: true }
    )
    gate.releaseInjectedClaudeAccountLaunch(preparation.injectedAccountReservationId)

    expect(preparation.injectedAccountId).toBe('oauth-plain')
  })

  it("refuses a plain launch when the token-only default's vault is gone, never using the shared login", async () => {
    const tokenA = createTokenOnlyAccount('token-a')
    const { runtimeAuth } = await createServices([tokenA], 'token-a')
    rmSync(tokenA.managedAuthPath, { recursive: true, force: true })

    await expect(runtimeAuth.prepareForClaudeLaunch()).rejects.toThrow(
      "The default Claude account's vault is unavailable on this host."
    )
  })
})
