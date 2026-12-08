// Why: the other persistence suites stub fsyncSync for speed (ORCA-1407, ORCA-1634), so this file
// alone proves Store's synchronous flush reaches the durable write, not just that the helper is durable.
import { closeSync, fsyncSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs'
import type * as NodeFs from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createStore, dataFile, testState } from './persistence-test-harness'

const syscalls = vi.hoisted(() => [] as string[])

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFs>()
  const patched = {
    ...actual,
    fsyncSync: (fd: number): void => {
      syscalls.push(actual.fstatSync(fd).isDirectory() ? 'fsync:directory' : 'fsync:file')
      actual.fsyncSync(fd)
    },
    renameSync: (from: NodeFs.PathLike, to: NodeFs.PathLike): void => {
      syscalls.push(`rename:${basename(String(to))}`)
      actual.renameSync(from, to)
    }
  }
  return { ...patched, default: patched }
})

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext: string) => Buffer.from(`encrypted:${plaintext}`, 'utf-8'),
    decryptString: (ciphertext: Buffer) => ciphertext.toString('utf-8').slice('encrypted:'.length)
  }
}))

vi.mock('./telemetry/client', () => ({ track: vi.fn() }))

function directoryFsyncSupported(directory: string): boolean {
  let fd: number | null = null
  try {
    fd = openSync(directory, 'r')
    fsyncSync(fd)
    return true
  } catch {
    return false
  } finally {
    if (fd !== null) {
      closeSync(fd)
    }
  }
}

beforeEach(() => {
  testState.dir = mkdtempSync(join(tmpdir(), 'orca-test-'))
})

afterEach(() => {
  rmSync(testState.dir, { recursive: true, force: true })
})

it('a live PTY id add fsyncs orca-data.json before its rename, and the directory after', async () => {
  const store = await createStore()
  const supported = directoryFsyncSupported(testState.dir)
  syscalls.length = 0

  store.addClaudeLivePtySessionId('claude-session-1', 'account-a')

  expect(JSON.parse(readFileSync(dataFile(), 'utf-8')).claudeLivePtySessionIds).toEqual([
    'claude-session-1'
  ])
  const rename = syscalls.indexOf('rename:orca-data.json')
  expect(rename).toBeGreaterThan(0)
  expect(syscalls.slice(rename - 1, rename + (supported ? 2 : 1))).toEqual(
    supported
      ? ['fsync:file', 'rename:orca-data.json', 'fsync:directory']
      : ['fsync:file', 'rename:orca-data.json']
  )
})
