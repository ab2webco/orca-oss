import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const provenance = vi.hoisted(() => ({
  read: vi.fn(async (_dir: string, contentHash: string) => ({
    pluginKey: 'acme.notes',
    contentHash,
    version: '1.4.0'
  }))
}))
vi.mock('./plugin-install-provenance', () => ({ readPluginInstallProvenance: provenance.read }))

import { readPluginRollbackVersion } from './plugin-rollback-version'

const CURRENT = 'a'.repeat(64)
const PREVIOUS = 'b'.repeat(64)

describe('readPluginRollbackVersion', () => {
  let pluginsDir: string
  let pluginDir: string

  beforeEach(async () => {
    pluginsDir = await mkdtemp(join(tmpdir(), 'orca-plugin-rollback-'))
    pluginDir = join(pluginsDir, 'acme.notes')
    await mkdir(join(pluginDir, CURRENT), { recursive: true })
    await writeFile(join(pluginDir, 'current'), `${CURRENT}\n`)
    provenance.read.mockClear()
  })

  afterEach(async () => {
    await rm(pluginsDir, { recursive: true, force: true })
  })

  it('names the version the one retained predecessor holds', async () => {
    await mkdir(join(pluginDir, PREVIOUS))
    await expect(readPluginRollbackVersion(pluginsDir, 'acme.notes')).resolves.toBe('1.4.0')
    expect(provenance.read).toHaveBeenCalledWith(pluginDir, PREVIOUS)
  })

  it('answers null whenever rollback would refuse', async () => {
    await expect(readPluginRollbackVersion(pluginsDir, 'acme.notes')).resolves.toBeNull()
    await mkdir(join(pluginDir, PREVIOUS))
    await mkdir(join(pluginDir, 'c'.repeat(64)))
    await expect(readPluginRollbackVersion(pluginsDir, 'acme.notes')).resolves.toBeNull()
    await expect(readPluginRollbackVersion(pluginsDir, '../escape')).resolves.toBeNull()
  })

  it('refuses a predecessor whose provenance names another plugin', async () => {
    await mkdir(join(pluginDir, PREVIOUS))
    provenance.read.mockResolvedValueOnce({
      pluginKey: 'other.plugin',
      contentHash: PREVIOUS,
      version: '9.9.9'
    })
    await expect(readPluginRollbackVersion(pluginsDir, 'acme.notes')).resolves.toBeNull()
  })
})
