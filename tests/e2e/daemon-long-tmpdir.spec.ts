import { existsSync, lstatSync, mkdirSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, expect } from './helpers/orca-app'
import {
  execInTerminal,
  waitForActivePanePtyId,
  waitForActiveTerminalManager,
  waitForTerminalOutput
} from './helpers/terminal'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { getDaemonFallbackDirectory } from '../../src/main/daemon/daemon-artifact-paths'
import { PROTOCOL_VERSION } from '../../src/main/daemon/types'
import { PTY_SESSION_ID_SEPARATOR } from '../../src/shared/pty-session-id-format'

// ORCA-1581: with a 150-char TMPDIR the profile and the daemon's TMPDIR fallback both passed
// sun_path, so the terminal daemon never started and terminals fell back to local PTYs.
const LONG_TMPDIR_LENGTH = 150
const SUN_PATH_LIMIT = process.platform === 'darwin' ? 104 : 108
const SOCKET_NAME = `daemon-v${PROTOCOL_VERSION}.sock`

let originalTmpdir: string | undefined
let longTmpdir: string | null = null

test.skip(process.platform === 'win32', 'Windows uses named pipes, not sun_path sockets')

test.beforeAll(() => {
  originalTmpdir = process.env.TMPDIR
  const base = path.join(os.tmpdir(), `orca-1581-${process.pid}-`)
  longTmpdir = base + 't'.repeat(Math.max(1, LONG_TMPDIR_LENGTH - base.length))
  mkdirSync(longTmpdir, { recursive: true })
  // Why: the fixture builds userData from os.tmpdir() and passes process.env to Electron,
  // so both the daemon's runtime directory and the app's own tmpdir() land under the long path.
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

function findDaemonSockets(userDataPath: string): string[] {
  const runtimeDir = path.join(userDataPath, 'daemon')
  const candidates = [
    runtimeDir,
    getDaemonFallbackDirectory(runtimeDir, longTmpdir!),
    getDaemonFallbackDirectory(runtimeDir, '/tmp')
  ].map((directory) => path.join(directory, SOCKET_NAME))
  return candidates.filter((candidate) => existsSync(candidate) && lstatSync(candidate).isSocket())
}

test('starts the terminal daemon when TMPDIR is 150 characters long', async ({
  electronApp,
  orcaPage
}) => {
  const userDataPath = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  expect(userDataPath.startsWith(longTmpdir!)).toBe(true)
  expect(longTmpdir!.length).toBeGreaterThanOrEqual(LONG_TMPDIR_LENGTH)

  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActiveTerminalManager(orcaPage, 30_000)
  const ptyId = await waitForActivePanePtyId(orcaPage)
  const marker = `ORCA_1581_LONG_TMPDIR_${Date.now()}`
  await execInTerminal(orcaPage, ptyId, `echo ${marker}`)
  await waitForTerminalOutput(orcaPage, marker)

  // Why: daemon-backed PTY ids carry the session separator; a local fail-open PTY does not.
  expect(ptyId).toContain(PTY_SESSION_ID_SEPARATOR)
  const sockets = findDaemonSockets(userDataPath)
  expect(sockets.length).toBeGreaterThan(0)
  for (const socket of sockets) {
    expect(Buffer.byteLength(socket, 'utf8')).toBeLessThan(SUN_PATH_LIMIT)
  }
})
