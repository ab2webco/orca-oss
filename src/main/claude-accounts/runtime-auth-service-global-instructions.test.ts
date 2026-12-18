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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, readFileSync, readlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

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

async function preparePinnedHostLaunch(accountId: string, authPath: string): Promise<void> {
  const store = createStore(
    createSettings({ claudeManagedAccounts: [createClaudeAccount(accountId, authPath)] })
  )
  const { ClaudeRuntimeAuthService } = await import('./runtime-auth-service')
  await new ClaudeRuntimeAuthService(store as never).prepareForClaudeLaunch({
    runtime: 'host',
    overrideAccountId: accountId
  })
}

describe('ClaudeRuntimeAuthService vault global instructions (ORCA-1767)', () => {
  beforeEach(() => {
    resetRuntimeAuthTestState()
  })

  afterEach(() => {
    cleanupRuntimeAuthTestState()
  })

  it("gives a pinned host vault the home CLAUDE.md import and a link to the home's rules", async () => {
    const homeRules = join(testState.fakeHomeDir, '.claude', 'rules')
    mkdirSync(homeRules, { recursive: true })
    writeFileSync(join(homeRules, 'style.md'), 'Rule text.\n', 'utf-8')
    const authPath = createManagedClaudeAuth(
      testState.userDataDir,
      'pinned-host-account',
      createClaudeCredentialsJson('pinned@example.com', 'pinned-token')
    )

    await preparePinnedHostLaunch('pinned-host-account', authPath)

    expect(readFileSync(join(authPath, 'CLAUDE.md'), 'utf-8')).toBe('@~/.claude/CLAUDE.md\n')
    expect(readlinkSync(join(authPath, 'rules'))).toBe(homeRules)
    expect(readFileSync(join(authPath, 'rules', 'style.md'), 'utf-8')).toBe('Rule text.\n')
  })

  it("leaves the user's own vault CLAUDE.md and rules folder exactly as they were", async () => {
    mkdirSync(join(testState.fakeHomeDir, '.claude', 'rules'), { recursive: true })
    const authPath = createManagedClaudeAuth(
      testState.userDataDir,
      'pinned-host-account',
      createClaudeCredentialsJson('pinned@example.com', 'pinned-token')
    )
    writeFileSync(join(authPath, 'CLAUDE.md'), 'Only this account.\n', 'utf-8')
    mkdirSync(join(authPath, 'rules'))
    writeFileSync(join(authPath, 'rules', 'own.md'), 'Own rule.\n', 'utf-8')

    await preparePinnedHostLaunch('pinned-host-account', authPath)

    expect(readFileSync(join(authPath, 'CLAUDE.md'), 'utf-8')).toBe('Only this account.\n')
    expect(readFileSync(join(authPath, 'rules', 'own.md'), 'utf-8')).toBe('Own rule.\n')
  })

  it('gives a pinned WSL vault the import but no rules link, which Windows cannot make for the distro', async () => {
    setPlatform('win32')
    vi.doMock('../wsl', () => ({
      getCachedWslDistros: () => ['Ubuntu'],
      getDefaultWslDistro: () => 'Ubuntu',
      getWslHome: () => join(testState.userDataDir, 'wsl-home'),
      listWslDistrosAsync: async () => ['Ubuntu'],
      parseWslUncPath: () => null,
      toWindowsWslPath: (value: string) => value
    }))
    mkdirSync(join(testState.fakeHomeDir, '.claude', 'rules'), { recursive: true })
    const authPath = createManagedClaudeAuth(
      testState.userDataDir,
      'wsl-account',
      createClaudeCredentialsJson('wsl@example.com', 'wsl-token')
    )
    const store = createStore(
      createSettings({
        claudeManagedAccounts: [
          createClaudeAccount('wsl-account', authPath, {
            managedAuthRuntime: 'wsl',
            wslDistro: 'Ubuntu',
            wslLinuxAuthPath: '/home/alice/.local/share/orca/claude-accounts/wsl-account/auth'
          })
        ]
      })
    )
    const { ClaudeRuntimeAuthService } = await import('./runtime-auth-service')

    const preparation = await new ClaudeRuntimeAuthService(store as never).prepareForClaudeLaunch({
      runtime: 'wsl',
      wslDistro: 'Ubuntu',
      overrideAccountId: 'wsl-account'
    })

    expect(preparation.provenance).toContain('managed:wsl-account:wsl:injected')
    expect(readFileSync(join(authPath, 'CLAUDE.md'), 'utf-8')).toBe('@~/.claude/CLAUDE.md\n')
    expect(existsSync(join(authPath, 'rules'))).toBe(false)
  })
})
