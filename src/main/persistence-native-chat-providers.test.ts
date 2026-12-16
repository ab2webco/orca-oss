import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { rmSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { PersistedState } from '../shared/persisted-state-types'
import { getDefaultPersistedState } from '../shared/constants'
import { testState, createStore, writeDataFile, readDataFile } from './persistence-test-harness'

// Stub the ~/.ssh/config parser so the SSH-import test drives the real Store with deterministic hosts, not the operator's actual ~/.ssh/config.
const { loadUserSshConfigMock, sshConfigHostsToTargetsMock } = vi.hoisted(() => ({
  loadUserSshConfigMock: vi.fn(),
  sshConfigHostsToTargetsMock: vi.fn()
}))

vi.mock('./ssh/ssh-config-parser', () => ({
  loadUserSshConfig: loadUserSshConfigMock,
  sshConfigHostsToTargets: sshConfigHostsToTargetsMock
}))
const { trackMock, getCohortAtEmitMock } = vi.hoisted(() => ({
  trackMock: vi.fn(),
  getCohortAtEmitMock: vi.fn()
}))

vi.mock('electron', () => ({
  app: {
    getPath: () => testState.dir
  },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext: string) => Buffer.from(`encrypted:${plaintext}`, 'utf-8'),
    decryptString: (ciphertext: Buffer) => {
      const decoded = ciphertext.toString('utf-8')
      if (!decoded.startsWith('encrypted:')) {
        throw new Error('invalid ciphertext')
      }
      return decoded.slice('encrypted:'.length)
    }
  }
}))

vi.mock('./telemetry/client', () => ({
  track: trackMock
}))

vi.mock('./telemetry/cohort-classifier', () => ({
  getCohortAtEmit: getCohortAtEmitMock
}))

describe('Store: per-agent chat choices', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-test-'))
    getCohortAtEmitMock.mockReturnValue({ nth_repo_added: 2 })
  })

  afterEach(() => {
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('holds no agent on its terminal in a new profile', async () => {
    const store = await createStore()
    expect(store.getSettings().nativeChatProviders).toEqual({})
  })

  it("keeps a saved Codex chat choice and Claude's", async () => {
    const persisted = getDefaultPersistedState(testState.dir)
    writeDataFile({
      ...persisted,
      settings: {
        ...persisted.settings,
        agentDefaultSurface: 'chat',
        nativeChatProviders: { codex: true, claude: false }
      }
    })

    const store = await createStore()

    expect(store.getSettings().nativeChatProviders).toEqual({ codex: true, claude: false })
    store.flush()
    expect((readDataFile() as PersistedState).settings.nativeChatProviders).toEqual({
      codex: true,
      claude: false
    })
  })

  it("carries an existing user's Experimental chat default into Open agents as", async () => {
    const persisted = getDefaultPersistedState(testState.dir)
    const { agentDefaultSurface: _unset, ...saved } = persisted.settings
    writeDataFile({
      ...persisted,
      settings: { ...saved, experimentalNativeChat: true, openAgentTabsInChatByDefault: true }
    })

    const store = await createStore()

    expect(store.getSettings().agentDefaultSurface).toBe('chat')
    store.flush()
    expect((readDataFile() as PersistedState).settings.agentDefaultSurface).toBe('chat')
  })

  it('opens agents in the terminal in a new profile', async () => {
    const store = await createStore()
    expect(store.getSettings().agentDefaultSurface).toBe('terminal')
  })
})
