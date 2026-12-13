import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDarwinUserTempDir, resetDarwinUserTempDirForTests } from './chat-darwin-user-temp-dir'

afterEach(() => resetDarwinUserTempDirForTests())

describe('getDarwinUserTempDir', () => {
  it("reads macOS's real per-user temp root once, and the OS temp dir elsewhere", async () => {
    const read = vi.fn(async () => '/var/folders/ab/T/')

    await expect(getDarwinUserTempDir('darwin', read)).resolves.toBe('/var/folders/ab/T/')
    await expect(getDarwinUserTempDir('darwin', read)).resolves.toBe('/var/folders/ab/T/')
    expect(read).toHaveBeenCalledTimes(1)
    await expect(getDarwinUserTempDir('linux', read)).resolves.toBe(tmpdir())
  })

  it('falls back to the OS temp dir without remembering a failed read', async () => {
    const read = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error('getconf failed'))
      .mockResolvedValue('relative/T')

    await expect(getDarwinUserTempDir('darwin', read)).resolves.toBe(tmpdir())
    await expect(getDarwinUserTempDir('darwin', read)).resolves.toBe(tmpdir())
    expect(read).toHaveBeenCalledTimes(2)
  })
})
