import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  createRuntimeTransportMetadata,
  getRuntimeSocketFallbackDirectory,
  RUNTIME_SOCKET_LAST_RESORT_ROOT,
  UNIX_SOCKET_PATH_LIMIT_BYTES
} from './runtime-socket-path'

describe('runtime socket path', () => {
  it.each([
    ['darwin', 104],
    ['linux', 108]
  ] as const)('uses a bounded fallback for an oversized %s endpoint', (platform, limit) => {
    const temporaryDirectory = '/tmp'
    const userDataPath = join('/profiles', `${platform}-${'u'.repeat(limit)}`)

    const transport = createRuntimeTransportMetadata(userDataPath, 12345, platform, 'runtime', {
      temporaryDirectory
    })

    expect(transport.kind).toBe('unix')
    expect(transport.endpoint.startsWith(userDataPath)).toBe(false)
    expect(Buffer.byteLength(transport.endpoint, 'utf8')).toBeLessThan(limit)
    expect(UNIX_SOCKET_PATH_LIMIT_BYTES[platform]).toBe(limit)
  })

  it('gives distinct userData profiles distinct stable fallbacks', () => {
    const temporaryDirectory = '/tmp'
    const first = createRuntimeTransportMetadata(
      join(temporaryDirectory, 'a'.repeat(120)),
      123,
      'darwin',
      'runtime',
      { temporaryDirectory }
    )
    const second = createRuntimeTransportMetadata(
      join(temporaryDirectory, 'b'.repeat(120)),
      123,
      'darwin',
      'runtime',
      { temporaryDirectory }
    )
    const firstAgain = createRuntimeTransportMetadata(
      join(temporaryDirectory, 'a'.repeat(120)),
      123,
      'darwin',
      'runtime',
      { temporaryDirectory }
    )

    expect(first.endpoint).not.toBe(second.endpoint)
    expect(firstAgain.endpoint).toBe(first.endpoint)
  })

  it.runIf(process.platform !== 'win32')('creates the fallback directory with mode 0700', () => {
    const temporaryDirectory = '/tmp'
    const userDataPath = join('/profiles', `mode-${process.pid}-${'u'.repeat(120)}`)
    const transport = createRuntimeTransportMetadata(userDataPath, 123, 'darwin', 'runtime', {
      temporaryDirectory
    })
    const fallbackDirectory = getRuntimeSocketFallbackDirectory(userDataPath, temporaryDirectory)

    expect(transport.endpoint.startsWith(fallbackDirectory)).toBe(true)
    expect(existsSync(fallbackDirectory)).toBe(true)
    expect(statSync(fallbackDirectory).mode & 0o777).toBe(0o700)
  })

  it.runIf(process.platform !== 'win32').each([
    ['darwin', 104],
    ['linux', 108]
  ] as const)(
    'falls back to a short /tmp directory when a 150-char TMPDIR makes both paths too long on %s',
    (platform, limit) => {
      const temporaryDirectory = join(tmpdir(), 't'.repeat(150))
      const userDataPath = join(temporaryDirectory, 'orca-e2e-userdata-abcdef')

      const transport = createRuntimeTransportMetadata(userDataPath, 12345, platform, 'runtime', {
        temporaryDirectory
      })
      const lastResort = getRuntimeSocketFallbackDirectory(
        userDataPath,
        RUNTIME_SOCKET_LAST_RESORT_ROOT
      )

      expect(transport.endpoint.startsWith(`${lastResort}/`)).toBe(true)
      expect(Buffer.byteLength(transport.endpoint, 'utf8')).toBeLessThan(limit)
      expect(statSync(lastResort).mode & 0o777).toBe(0o700)
    }
  )

  it.runIf(process.platform !== 'win32')(
    'refuses a last-resort directory another path already occupies as a file',
    () => {
      const lastResortRoot = mkdtempSync(join('/tmp', 'lr-'))
      const userDataPath = join(tmpdir(), 'u'.repeat(150))
      const lastResort = getRuntimeSocketFallbackDirectory(userDataPath, lastResortRoot)
      try {
        // Why: a file squatting on the name must not be accepted as the socket directory.
        writeFileSync(lastResort, '')
        expect(() =>
          createRuntimeTransportMetadata(userDataPath, 123, 'darwin', 'runtime', {
            temporaryDirectory: join(tmpdir(), 't'.repeat(150)),
            lastResortRoot
          })
        ).toThrow('is not a private directory')
      } finally {
        rmSync(lastResortRoot, { recursive: true, force: true })
      }
    }
  )

  it.each([
    ['darwin', 104, 'macOS'],
    ['linux', 108, 'Linux']
  ] as const)(
    'names the %s sun_path limit and every candidate length when none fits',
    (platform, limit, platformName) => {
      const temporaryDirectory = join(tmpdir(), 't'.repeat(limit))
      const lastResortRoot = join(tmpdir(), 'r'.repeat(limit))
      const userDataPath = join(tmpdir(), 'u'.repeat(limit))

      let thrown: NodeJS.ErrnoException | null = null
      try {
        createRuntimeTransportMetadata(userDataPath, 123, platform, 'runtime', {
          temporaryDirectory,
          lastResortRoot
        })
      } catch (error) {
        thrown = error as NodeJS.ErrnoException
      }

      expect(thrown?.code).toBe('ENAMETOOLONG')
      expect(thrown?.message).toContain(
        `Unix socket path exceeds the ${limit}-byte ${platformName} sun_path limit`
      )
      expect(thrown?.message.match(/ is \d+ bytes/g)).toHaveLength(3)
    }
  )

  it('keeps Windows on its named-pipe namespace', () => {
    const transport = createRuntimeTransportMetadata(
      join(tmpdir(), 'u'.repeat(200)),
      123,
      'win32',
      'runtime'
    )

    expect(transport).toEqual({
      kind: 'named-pipe',
      endpoint: '\\\\.\\pipe\\orca-123-runt'
    })
  })
})
