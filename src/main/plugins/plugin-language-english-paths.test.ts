import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const asset = vi.hoisted(() => ({ path: '' }))
vi.mock('../../renderer/src/i18n/locales/en.json?asset', () => ({
  get default() {
    return asset.path
  }
}))

describe('loadEnglishTranslatablePaths', () => {
  let dir: string

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'orca-english-paths-'))
  })
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it("reads the shipped English catalog's string paths once, and again after a failed read", async () => {
    vi.resetModules()
    const { loadEnglishTranslatablePaths } = await import('./plugin-language-english-paths')
    asset.path = join(dir, 'missing.json')
    await expect(loadEnglishTranslatablePaths()).rejects.toThrow()

    asset.path = join(dir, 'en.json')
    await writeFile(asset.path, JSON.stringify({ common: { save: 'Save', empty: '' } }))
    const paths = await loadEnglishTranslatablePaths()
    expect([...paths]).toEqual(['common.save'])

    await writeFile(asset.path, JSON.stringify({ other: { key: 'Changed' } }))
    await expect(loadEnglishTranslatablePaths()).resolves.toBe(paths)
  })
})
