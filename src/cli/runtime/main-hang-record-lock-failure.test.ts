import type * as NodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { withMainHangRecord, type MainHangCaptureOptions } from './main-hang-record-hint'
import { RuntimeClientError } from './types'

// Why a module mock: a full disk or a denied write cannot be made on demand in a temp folder.
const failure = vi.hoisted(() => ({
  code: null as string | null,
  op: null as string | null,
  under: '\0'
}))

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFs>()
  const failing = <T extends (...args: never[]) => unknown>(op: string, original: T): T =>
    ((...args: Parameters<T>) => {
      const path = String(args[0])
      if (
        failure.code &&
        (failure.op === null || failure.op === op) &&
        path.startsWith(failure.under)
      ) {
        throw Object.assign(new Error(`${failure.code}: ${op} '${path}'`), { code: failure.code })
      }
      return original(...args)
    }) as T
  const mocked = {
    ...actual,
    mkdirSync: failing('mkdirSync', actual.mkdirSync),
    writeFileSync: failing('writeFileSync', actual.writeFileSync),
    linkSync: failing('linkSync', actual.linkSync),
    renameSync: failing('renameSync', actual.renameSync),
    readFileSync: failing('readFileSync', actual.readFileSync),
    rmSync: failing('rmSync', actual.rmSync)
  }
  return { ...mocked, default: mocked }
})

const MESSAGE = 'Timed out waiting for the Orca Lab runtime to respond.'
const REQUEST_ID = 'req-7f1c'

// ORCA-1820 M1: the lock threw a bare fs error, and the timeout and its request id were lost.
describe('withMainHangRecord when the capture lock or recorder fails', () => {
  let userData: string
  beforeEach(() => {
    userData = mkdtempSync(join(tmpdir(), 'hang-lock-failure-'))
    mkdirSync(join(userData, 'logs'))
    // Why: the mock fails only the record folder, never the test's own setup or other files.
    failure.under = join(userData, 'logs')
  })
  afterEach(() => {
    failure.code = null
    failure.op = null
    rmSync(userData, { recursive: true, force: true })
  })

  const timeout = (): RuntimeClientError =>
    new RuntimeClientError('runtime_timeout', MESSAGE, { orchestrationRequestId: REQUEST_ID })

  const expectTimeoutKept = (result: unknown): void => {
    expect(result).toBeInstanceOf(RuntimeClientError)
    const error = result as RuntimeClientError
    expect(error.code).toBe('runtime_timeout')
    expect(error.message.startsWith(MESSAGE)).toBe(true)
    expect(error.data).toMatchObject({ orchestrationRequestId: REQUEST_ID })
  }

  const hint = (startCapture: (options: MainHangCaptureOptions) => number | undefined) =>
    withMainHangRecord(
      timeout(),
      {
        userDataPath: userData,
        pid: process.pid,
        method: 'orchestration.send',
        timeoutMs: 60_000,
        mayCapture: true
      },
      { probe: async () => false, isAlive: () => true, startCapture }
    )

  for (const code of ['EACCES', 'ENOSPC', 'EPERM']) {
    it(`keeps the timeout and its request id when every write to the record folder fails with ${code}`, async () => {
      failure.code = code
      const startCapture = vi.fn(() => undefined)
      const result = await hint(startCapture)
      expectTimeoutKept(result)
      expect((result as RuntimeClientError).message).toBe(
        `${MESSAGE} The CLI could not start recording Orca Lab process ${process.pid}.`
      )
      expect(startCapture).not.toHaveBeenCalled()
    })

    for (const op of ['mkdirSync', 'writeFileSync', 'linkSync', 'renameSync', 'rmSync']) {
      it(`keeps the timeout and its request id when the lock's ${op} fails with ${code}`, async () => {
        failure.code = code
        failure.op = op
        expectTimeoutKept(await hint(vi.fn(() => undefined)))
      })
    }

    it(`keeps the timeout when a lock in the way cannot be read (${code})`, async () => {
      // A lock another capture left; reading it fails.
      const { writeFileSync } = await import('node:fs')
      writeFileSync(
        join(userData, 'logs', `main-hang-${process.pid}-capture.lock`),
        JSON.stringify({ ownerPid: 4242, reportPath: 'x.txt', startedAt: Date.now() })
      )
      failure.code = code
      failure.op = 'readFileSync'
      expectTimeoutKept(await hint(vi.fn(() => undefined)))
    })

    it(`keeps the timeout when the lock cannot be handed to the capture (${code})`, async () => {
      const startCapture = vi.fn(() => {
        failure.code = code
        failure.op = 'renameSync'
        return 5151
      })
      const result = await hint(startCapture)
      expectTimeoutKept(result)
      expect((result as RuntimeClientError).message).toContain('The CLI is recording where')
    })

    it(`keeps the timeout when the capture fails and its lock cannot be freed (${code})`, async () => {
      const startCapture = vi.fn((): number => {
        failure.code = code
        failure.op = null
        throw Object.assign(new Error(`${code}: spawn`), { code })
      })
      const result = await hint(startCapture)
      expectTimeoutKept(result)
      expect((result as RuntimeClientError).message).toBe(
        `${MESSAGE} The CLI could not start recording Orca Lab process ${process.pid}.`
      )
    })
  }
})
