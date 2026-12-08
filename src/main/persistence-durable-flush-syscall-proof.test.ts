// Why: the other persistence suites stub fsyncSync for speed (ORCA-1407, ORCA-1634), so this file
// alone proves Store's synchronous and debounced async flushes reach a durable write.
import {
  closeSync,
  fsyncSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  statSync
} from 'node:fs'
import type * as NodeFs from 'node:fs'
import type * as NodeFsPromises from 'node:fs/promises'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createStore, dataFile, testState } from './persistence-test-harness'

type AsyncSyscall =
  | { op: 'sync'; path: string; fileBytes: number | null }
  | { op: 'rename'; from: string; to: string }

const syscalls = vi.hoisted(() => [] as string[])
const asyncSyscalls = vi.hoisted(() => [] as AsyncSyscall[])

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

// Why paths and sizes, not kinds: only a sync of the very temp file the rename publishes, taken
// after the whole payload was written to it, proves the payload reached disk before its final name.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFsPromises>()
  const patched = {
    ...actual,
    open: async (...args: Parameters<typeof actual.open>) => {
      const handle = await actual.open(...args)
      const sync = handle.sync.bind(handle)
      handle.sync = async () => {
        const stats = await handle.stat()
        const fileBytes = stats.isFile() ? stats.size : null
        asyncSyscalls.push({ op: 'sync', path: String(args[0]), fileBytes })
        return sync()
      }
      return handle
    },
    rename: async (from: NodeFs.PathLike, to: NodeFs.PathLike) => {
      asyncSyscalls.push({ op: 'rename', from: String(from), to: String(to) })
      return actual.rename(from, to)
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
  vi.useRealTimers()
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

it('a debounced save syncs its temp file before the rename, and the directory after', async () => {
  vi.useFakeTimers()
  const store = await createStore()
  const supported = directoryFsyncSupported(testState.dir)
  asyncSyscalls.length = 0

  store.updateUI({ sidebarWidth: 321 })
  vi.advanceTimersByTime(1_000)
  await store.waitForPendingWrite()

  expect(JSON.parse(readFileSync(dataFile(), 'utf-8')).ui.sidebarWidth).toBe(321)
  const rename = asyncSyscalls.findIndex((call) => call.op === 'rename' && call.to === dataFile())
  expect(rename).toBeGreaterThan(0)
  const tmpFile = (asyncSyscalls[rename] as { from: string }).from
  expect(asyncSyscalls.slice(rename - 1, rename + (supported ? 2 : 1))).toEqual([
    { op: 'sync', path: tmpFile, fileBytes: statSync(dataFile()).size },
    { op: 'rename', from: tmpFile, to: dataFile() },
    ...(supported ? [{ op: 'sync', path: testState.dir, fileBytes: null }] : [])
  ])
})
