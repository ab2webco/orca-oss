import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeManagedAccount } from '../../shared/types'
import { restorePlatform, setPlatform } from './claude-account-service-test-harness'
import { createIsolatedTestProfilePath } from './claude-service-test-profile'

const TEST_ROOT = createIsolatedTestProfilePath('orca-claude-service-wsl-endpoint-edit-test')
const LINUX_VAULT = '/home/dev/.local/share/orca/claude-accounts/wsl-glm/auth'
const UNC_VAULT =
  '\\\\wsl.localhost\\Ubuntu-24.04\\home\\dev\\.local\\share\\orca\\claude-accounts\\wsl-glm\\auth'

const mocks = vi.hoisted(() => ({
  execFileSync: vi.fn(),
  files: new Map<string, string>()
}))

vi.mock('electron', () => ({ app: { getPath: () => TEST_ROOT } }))
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  execFileSync: mocks.execFileSync
}))
// Why: the vault lives behind \\wsl.localhost, which only Windows can open; this records what reaches it.
vi.mock('./managed-auth-path', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  readClaudeManagedAuthFile: (dir: string, name: string) =>
    mocks.files.get(`${dir}|${name}`) ?? null,
  writeClaudeManagedAuthFile: (dir: string, name: string, contents: string) => {
    mocks.files.set(`${dir}|${name}`, contents)
  }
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

function wslEndpointAccount(): ClaudeManagedAccount {
  return {
    id: 'wsl-glm',
    email: 'WSL GLM',
    managedAuthPath: UNC_VAULT,
    managedAuthRuntime: 'wsl',
    wslDistro: 'Ubuntu-24.04',
    wslLinuxAuthPath: LINUX_VAULT,
    authMethod: 'custom-endpoint',
    endpointLabel: 'WSL GLM',
    endpointBaseUrl: 'https://api.z.ai/api/anthropic',
    endpointModel: 'glm-4.6',
    organizationUuid: null,
    organizationName: null,
    createdAt: 1,
    updatedAt: 1,
    lastAuthenticatedAt: 1
  }
}

describe('ClaudeAccountService WSL custom endpoint edit (ORCA-1381)', () => {
  let settings: {
    claudeManagedAccounts: ClaudeManagedAccount[]
    activeClaudeManagedAccountId: null
  }

  beforeEach(() => {
    setPlatform('win32')
    mocks.files.clear()
    mocks.files.set(
      `${UNC_VAULT}|settings.json`,
      `${JSON.stringify({
        hooks: { Stop: [] },
        env: {
          ANTHROPIC_BASE_URL: 'https://api.z.ai/api/anthropic',
          ANTHROPIC_AUTH_TOKEN: 'secret',
          ANTHROPIC_MODEL: 'glm-4.6',
          ANTHROPIC_DEFAULT_HAIKU_MODEL: 'glm-4.5-air'
        }
      })}\n`
    )
    // Why: the ownership check runs readlink inside the distro and prints the canonical vault.
    mocks.execFileSync.mockReset()
    mocks.execFileSync.mockReturnValue(`${LINUX_VAULT}\n`)
    settings = { claudeManagedAccounts: [wslEndpointAccount()], activeClaudeManagedAccountId: null }
  })

  afterEach(() => {
    restorePlatform()
  })

  async function createService() {
    const store = {
      getSettings: vi.fn(() => settings),
      getAllWorktreeMeta: vi.fn(() => ({})),
      updateSettings: vi.fn((updates: Partial<typeof settings>) => {
        settings = { ...settings, ...updates }
        return settings
      })
    }
    const { ClaudeAccountService } = await import('./service')
    return new ClaudeAccountService(
      store as never,
      {
        evictInactiveClaudeCache: vi.fn(),
        clearClaudeAccountAuthVerdict: vi.fn(),
        getActiveClaudeSessionModel: vi.fn(() => null),
        refreshForClaudeAccountChange: vi.fn(async () => ({ accounts: [], activeAccountId: null }))
      } as never,
      {
        clearLastWrittenCredentialsJson: vi.fn(),
        syncForCurrentSelection: vi.fn(async () => {}),
        forceMaterializeCurrentSelectionForRollback: vi.fn(async () => {})
      } as never
    )
  }

  it('pre-fills the edit dialog from the settings.json in the distro', async () => {
    const service = await createService()

    expect(service.getCustomEndpointAccountConfig('wsl-glm')).toMatchObject({
      haikuModel: 'glm-4.5-air',
      hasToken: true
    })
  })

  it('rewrites the endpoint in the distro vault, keeps the token and other keys, and updates the account', async () => {
    const service = await createService()

    await service.updateCustomEndpointAccount({
      accountId: 'wsl-glm',
      label: 'WSL GLM 5',
      baseUrl: 'https://open.bigmodel.cn/api/anthropic',
      model: 'glm-5',
      haikuModel: null
    })

    const written = JSON.parse(mocks.files.get(`${UNC_VAULT}|settings.json`)!)
    expect(written.hooks).toEqual({ Stop: [] })
    expect(written.env).toMatchObject({
      ANTHROPIC_BASE_URL: 'https://open.bigmodel.cn/api/anthropic',
      ANTHROPIC_AUTH_TOKEN: 'secret',
      ANTHROPIC_MODEL: 'glm-5'
    })
    expect(written.env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBeUndefined()
    expect(settings.claudeManagedAccounts[0]).toMatchObject({
      email: 'WSL GLM 5',
      endpointBaseUrl: 'https://open.bigmodel.cn/api/anthropic',
      endpointModel: 'glm-5',
      managedAuthRuntime: 'wsl'
    })
  })

  it('refuses the edit when the distro cannot prove the vault is Orca-owned', async () => {
    mocks.execFileSync.mockImplementation(() => {
      throw new Error('exit 35')
    })
    const service = await createService()

    await expect(
      service.updateCustomEndpointAccount({
        accountId: 'wsl-glm',
        label: 'WSL GLM',
        baseUrl: 'https://api.z.ai/api/anthropic'
      })
    ).rejects.toThrow('Managed Claude auth storage is not owned by Orca Lab.')
    expect(settings.claudeManagedAccounts[0].updatedAt).toBe(1)
  })
})
