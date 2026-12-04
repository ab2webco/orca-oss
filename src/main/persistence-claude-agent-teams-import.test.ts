import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { rmSync, mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { testState, createStore, writeDataFile, readDataFile } from './persistence-test-harness'
import type { PersistedState } from '../shared/persisted-state-types'

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext: string) => Buffer.from(`encrypted:${plaintext}`, 'utf-8'),
    decryptString: (ciphertext: Buffer) => ciphertext.toString('utf-8').replace(/^encrypted:/, '')
  }
}))

vi.mock('./telemetry/client', () => ({ track: vi.fn() }))
vi.mock('./telemetry/cohort-classifier', () => ({ getCohortAtEmit: () => ({}) }))

describe('Claude Agent Teams turned off by the old-settings import (ORCA-698)', () => {
  beforeEach(() => {
    testState.dir = mkdtempSync(join(tmpdir(), 'orca-698-store-'))
  })

  afterEach(() => {
    rmSync(testState.dir, { recursive: true, force: true })
  })

  it('records that the import, not the user, turned it off for a settings file without the migration flag', async () => {
    writeDataFile({ settings: { disabledTuiAgents: ['codex'] } })
    const store = await createStore()

    expect(store.getSettings().disabledTuiAgents).toEqual(['codex', 'claude-agent-teams'])
    expect(store.getSettings().claudeAgentTeamsDisabledByImport).toBe(true)
    store.flush()
    expect((readDataFile() as PersistedState).settings.claudeAgentTeamsDisabledByImport).toBe(true)
  })

  it('keeps the record across later loads', async () => {
    writeDataFile({ settings: { disabledTuiAgents: [] } })
    ;(await createStore()).flush()

    const reloaded = await createStore()
    expect(reloaded.getSettings().disabledTuiAgents).toEqual(['claude-agent-teams'])
    expect(reloaded.getSettings().claudeAgentTeamsDisabledByImport).toBe(true)
  })

  it('does not record an import for a user who turned it off after the migration ran', async () => {
    writeDataFile({
      settings: {
        claudeAgentTeamsDefaultDisabledMigrated: true,
        disabledTuiAgents: ['claude-agent-teams']
      }
    })
    const store = await createStore()

    expect(store.getSettings().disabledTuiAgents).toEqual(['claude-agent-teams'])
    expect(store.getSettings().claudeAgentTeamsDisabledByImport).not.toBe(true)
  })

  it('does not record an import when the old file already had it off', async () => {
    writeDataFile({ settings: { disabledTuiAgents: ['claude-agent-teams'] } })
    const store = await createStore()

    expect(store.getSettings().claudeAgentTeamsDisabledByImport).not.toBe(true)
  })

  it('drops the record once the user turns it back on, so a later off stays theirs', async () => {
    writeDataFile({ settings: { disabledTuiAgents: [] } })
    const store = await createStore()

    store.updateSettings({ disabledTuiAgents: ['codex'] })
    expect(store.getSettings().claudeAgentTeamsDisabledByImport).toBe(false)

    store.updateSettings({ disabledTuiAgents: ['claude-agent-teams'] })
    expect(store.getSettings().claudeAgentTeamsDisabledByImport).toBe(false)
  })

  it('keeps the record while the user changes other agents and leaves it off', async () => {
    writeDataFile({ settings: { disabledTuiAgents: [] } })
    const store = await createStore()

    store.updateSettings({ disabledTuiAgents: ['claude-agent-teams', 'gemini'] })
    expect(store.getSettings().claudeAgentTeamsDisabledByImport).toBe(true)
  })
})
