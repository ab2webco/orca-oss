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
  testState
} from './runtime-auth-service-test-harness'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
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

type VaultSettings = {
  theme?: string
  hooks?: Record<string, { matcher?: string; hooks: { command: string; args?: string[] }[] }[]>
  autoCompactWindow?: number | string
  modelSettings?: Record<string, { autoCompactWindow?: number | string; effort?: string }>
}

async function launchPinnedVault(vaultSettings: Record<string, unknown>): Promise<VaultSettings> {
  const authPath = createManagedClaudeAuth(
    testState.userDataDir,
    'pinned-host-account',
    createClaudeCredentialsJson('pinned@example.com', 'pinned-token')
  )
  writeFileSync(join(authPath, 'settings.json'), `${JSON.stringify(vaultSettings)}\n`, 'utf-8')
  const store = createStore(
    createSettings({
      claudeManagedAccounts: [createClaudeAccount('pinned-host-account', authPath)]
    })
  )
  const { ClaudeRuntimeAuthService } = await import('./runtime-auth-service')
  await new ClaudeRuntimeAuthService(store as never).prepareForClaudeLaunch({
    runtime: 'host',
    overrideAccountId: 'pinned-host-account'
  })
  return JSON.parse(readFileSync(join(authPath, 'settings.json'), 'utf-8')) as VaultSettings
}

describe('ClaudeRuntimeAuthService autocompact window seed (ORCA-1030)', () => {
  beforeEach(() => {
    resetRuntimeAuthTestState()
  })

  afterEach(() => {
    cleanupRuntimeAuthTestState()
  })

  it('writes the 400k window for every 1M model of a pinned vault that has none', async () => {
    const vault = await launchPinnedVault({ theme: 'dark' })

    expect(vault.theme).toBe('dark')
    expect(vault.modelSettings).toEqual({
      'claude-opus-5-5': { autoCompactWindow: 400000 },
      'claude-sonnet-5-5': { autoCompactWindow: 400000 },
      'claude-haiku-5-5': { autoCompactWindow: 400000 },
      'claude-fable-5-2': { autoCompactWindow: 400000 }
    })
  })

  it('keeps a per-model value the person set, "auto" included, and fills only the gaps', async () => {
    const vault = await launchPinnedVault({
      modelSettings: {
        'claude-opus-5-5': { autoCompactWindow: 600000 },
        'claude-sonnet-5-5': { autoCompactWindow: 'auto' },
        'claude-haiku-5-5': { effort: 'low' }
      }
    })

    expect(vault.modelSettings).toEqual({
      'claude-opus-5-5': { autoCompactWindow: 600000 },
      'claude-sonnet-5-5': { autoCompactWindow: 'auto' },
      'claude-haiku-5-5': { effort: 'low', autoCompactWindow: 400000 },
      'claude-fable-5-2': { autoCompactWindow: 400000 }
    })
  })

  it('never seeds under a top-level window, which a per-model entry would override', async () => {
    const vault = await launchPinnedVault({ autoCompactWindow: 700000 })

    expect(vault.autoCompactWindow).toBe(700000)
    expect(vault.modelSettings).toBeUndefined()
  })

  it('gives the pinned vault the PreCompact gate on automatic compaction', async () => {
    const vault = await launchPinnedVault({})

    const gate = vault.hooks?.PreCompact?.[0]
    expect(gate?.matcher).toBe('auto')
    const hook = gate?.hooks[0]
    expect([hook?.command, ...(hook?.args ?? [])].join(' ')).toContain('claude-precompact-gate')
  })

  it('leaves a modelSettings value it cannot read untouched', async () => {
    const vault = await launchPinnedVault({
      modelSettings: ['not', 'an', 'object']
    })

    expect(vault.modelSettings).toEqual(['not', 'an', 'object'])
  })
})
