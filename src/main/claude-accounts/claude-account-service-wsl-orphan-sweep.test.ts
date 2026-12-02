import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { restorePlatform, setPlatform } from './claude-account-service-test-harness'
import { createIsolatedTestProfilePath } from './claude-service-test-profile'

const TEST_ROOT = createIsolatedTestProfilePath('orca-claude-service-wsl-orphan-sweep-test')

const mocks = vi.hoisted(() => ({
  execFileSync: vi.fn(),
  sweepOrphanWslClaudeAuthDirs: vi.fn(async () => [] as string[])
}))

vi.mock('electron', () => ({ app: { getPath: () => TEST_ROOT } }))
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  execFileSync: mocks.execFileSync
}))
vi.mock('./wsl-orphan-auth-sweep', () => ({
  sweepOrphanWslClaudeAuthDirs: mocks.sweepOrphanWslClaudeAuthDirs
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

describe('ClaudeAccountService WSL orphan auth sweep (ORCA-1381)', () => {
  beforeEach(() => {
    setPlatform('win32')
    mocks.sweepOrphanWslClaudeAuthDirs.mockClear()
    mocks.execFileSync.mockReset()
    mocks.execFileSync.mockImplementation((_file: string, args: string[]) => {
      const script = args.at(-1) ?? ''
      if (script.includes('WSL_DISTRO_NAME')) {
        return 'Ubuntu\n/home/dev\n'
      }
      if (script.startsWith('mkdir -p')) {
        return ''
      }
      return '/home/dev/.local/share/orca/claude-accounts/new-acct/auth\n'
    })
  })

  afterEach(() => {
    restorePlatform()
  })

  async function createService() {
    const settings = {
      claudeManagedAccounts: [{ id: 'existing-acct' }],
      activeClaudeManagedAccountId: null
    }
    const { ClaudeAccountService } = await import('./service')
    return new ClaudeAccountService(
      { getSettings: () => settings, updateSettings: vi.fn() } as never,
      {} as never,
      {} as never
    ) as unknown as {
      createManagedAuthDir(id: string, target?: { runtime?: string; wslDistro?: string }): unknown
    }
  }

  it('sweeps the distro a WSL account is added to, keeping every registered account and the new one', async () => {
    const service = await createService()

    service.createManagedAuthDir('new-acct', { runtime: 'wsl', wslDistro: 'Ubuntu' })

    expect(mocks.sweepOrphanWslClaudeAuthDirs).toHaveBeenCalledWith('Ubuntu', [
      'existing-acct',
      'new-acct'
    ])
  })

  it('does not sweep for a host account', async () => {
    setPlatform('linux')
    const service = await createService()

    service.createManagedAuthDir('host-acct')

    expect(mocks.sweepOrphanWslClaudeAuthDirs).not.toHaveBeenCalled()
  })
})
