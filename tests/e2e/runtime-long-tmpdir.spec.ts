import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, expect } from './helpers/orca-app'

// ORCA-1265 / ORCA-1277: a 130-char TMPDIR put both the userData socket and its
// TMPDIR fallback past sun_path, so the app ran with no runtime metadata at all.
const LONG_TMPDIR_LENGTH = 130
const SUN_PATH_LIMIT = process.platform === 'darwin' ? 104 : 108

let originalTmpdir: string | undefined
let longTmpdir: string | null = null

test.skip(process.platform === 'win32', 'Windows uses named pipes, not sun_path sockets')

test.beforeAll(() => {
  originalTmpdir = process.env.TMPDIR
  const base = path.join(os.tmpdir(), `orca-1265-${process.pid}-`)
  longTmpdir = base + 't'.repeat(Math.max(1, LONG_TMPDIR_LENGTH - base.length))
  mkdirSync(longTmpdir, { recursive: true })
  // Why: the fixture builds userData from os.tmpdir() and passes process.env to Electron,
  // so both the profile and the app's own tmpdir() land under the long path.
  process.env.TMPDIR = longTmpdir
})

test.afterAll(() => {
  if (originalTmpdir === undefined) {
    delete process.env.TMPDIR
  } else {
    process.env.TMPDIR = originalTmpdir
  }
  if (longTmpdir) {
    rmSync(longTmpdir, { recursive: true, force: true })
  }
})

test('starts the runtime when TMPDIR is 130 characters long', async ({ electronApp }) => {
  const userDataPath = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  expect(userDataPath.startsWith(longTmpdir!)).toBe(true)
  expect(longTmpdir!.length).toBeGreaterThanOrEqual(LONG_TMPDIR_LENGTH)

  const metadataPath = path.join(userDataPath, 'orca-runtime.json')
  let endpoint = ''
  await expect
    .poll(
      () => {
        try {
          const metadata = JSON.parse(readFileSync(metadataPath, 'utf8')) as {
            transports?: { kind: string; endpoint: string }[]
          }
          endpoint = metadata.transports?.find((t) => t.kind === 'unix')?.endpoint ?? ''
        } catch {
          endpoint = ''
        }
        return endpoint
      },
      {
        timeout: 30_000,
        message: `runtime metadata with a unix endpoint at ${metadataPath}`
      }
    )
    .not.toBe('')
  expect(Buffer.byteLength(endpoint, 'utf8')).toBeLessThan(SUN_PATH_LIMIT)
})
