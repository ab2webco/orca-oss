import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getRuntimeBindFailurePath } from '../../shared/runtime-bootstrap'
import { OrcaRuntimeService } from './orca-runtime'
import { OrcaRuntimeRpcServer } from './runtime-rpc'
import { readRuntimeMetadata } from './runtime-metadata'
import { UNIX_SOCKET_PATH_LIMIT_BYTES } from './runtime-socket-path'
import type * as RuntimeSocketPath from './runtime-socket-path'

const socketPathFailure = vi.hoisted(() => ({ error: null as Error | null }))

vi.mock('./runtime-socket-path', async (importOriginal) => {
  const actual = await importOriginal<typeof RuntimeSocketPath>()
  return {
    ...actual,
    createRuntimeTransportMetadata: (
      ...args: Parameters<typeof actual.createRuntimeTransportMetadata>
    ) => {
      if (socketPathFailure.error) {
        throw socketPathFailure.error
      }
      return actual.createRuntimeTransportMetadata(...args)
    }
  }
})

const limit =
  process.platform === 'darwin'
    ? UNIX_SOCKET_PATH_LIMIT_BYTES.darwin
    : UNIX_SOCKET_PATH_LIMIT_BYTES.linux

let originalTmpdir: string | undefined
let root: string
let longTmpdir: string

beforeEach(() => {
  originalTmpdir = process.env.TMPDIR
  root = mkdtempSync(join(tmpdir(), 'orca-long-tmpdir-'))
  longTmpdir = join(root, 't'.repeat(150))
  mkdirSync(longTmpdir)
  process.env.TMPDIR = longTmpdir
  socketPathFailure.error = null
})

afterEach(() => {
  if (originalTmpdir === undefined) {
    delete process.env.TMPDIR
  } else {
    process.env.TMPDIR = originalTmpdir
  }
  rmSync(root, { recursive: true, force: true })
})

function createServer(userDataPath: string): OrcaRuntimeRpcServer {
  return new OrcaRuntimeRpcServer({ runtime: new OrcaRuntimeService(), userDataPath })
}

describe.runIf(process.platform !== 'win32')('OrcaRuntimeRpcServer under a 150-char TMPDIR', () => {
  it('binds a socket within sun_path and publishes metadata', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'orca-e2e-userdata-'))
    expect(userDataPath.startsWith(longTmpdir)).toBe(true)
    const server = createServer(userDataPath)

    await server.start()
    try {
      const endpoint = readRuntimeMetadata(userDataPath)?.transports.find(
        (t) => t.kind === 'unix'
      )?.endpoint
      expect(endpoint).toBeDefined()
      expect(Buffer.byteLength(endpoint!, 'utf8')).toBeLessThan(limit)
      expect(existsSync(getRuntimeBindFailurePath(userDataPath))).toBe(false)
    } finally {
      await server.stop()
    }
  })

  it('records why the socket never bound, and clears it once a start succeeds', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'orca-e2e-userdata-'))
    socketPathFailure.error = new Error(
      'Unix socket path exceeds the 104-byte macOS sun_path limit'
    )

    await expect(createServer(userDataPath).start()).rejects.toThrow('sun_path limit')
    const record = JSON.parse(readFileSync(getRuntimeBindFailurePath(userDataPath), 'utf8'))
    expect(record).toMatchObject({
      pid: process.pid,
      message: 'Unix socket path exceeds the 104-byte macOS sun_path limit'
    })
    expect(readRuntimeMetadata(userDataPath)).toBeNull()

    socketPathFailure.error = null
    const server = createServer(userDataPath)
    await server.start()
    try {
      expect(existsSync(getRuntimeBindFailurePath(userDataPath))).toBe(false)
    } finally {
      await server.stop()
    }
  })
})
