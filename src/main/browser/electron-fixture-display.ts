import { spawn, spawnSync, type ChildProcess, type SpawnSyncReturns } from 'node:child_process'
import { readFixtureResult } from './electron-fixture-steps'

const DISPLAY_READY_TIMEOUT_MS = 15_000
const FIXTURE_TIMEOUT_MS = 60_000

export type FixtureDisplay = { display: string; server: ChildProcess; stop: () => void }

// Why -displayfd (ORCA-661): Xvfb binds the first free display itself, so concurrent fixtures never
// share one. `xvfb-run --auto-servernum` probes lock files first and can hand two runs the same number.
export function startFixtureDisplay(): Promise<FixtureDisplay> {
  return new Promise((resolve, reject) => {
    const server = spawn(
      'Xvfb',
      ['-displayfd', '3', '-nolisten', 'tcp', '-noreset', '-screen', '0', '1280x1024x24'],
      { stdio: ['ignore', 'ignore', 'pipe', 'pipe'] }
    )
    let stderr = ''
    let announced = ''
    const fail = (reason: string): void => {
      clearTimeout(timer)
      server.kill('SIGKILL')
      reject(new Error(`X server for the Electron fixture: ${reason}\n${stderr}`))
    }
    const timer = setTimeout(() => fail('no display announced in time'), DISPLAY_READY_TIMEOUT_MS)
    server.stderr?.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
    server.once('error', (error: NodeJS.ErrnoException) =>
      fail(error.code === 'ENOENT' ? 'Xvfb is not installed (apt-get install xvfb)' : error.message)
    )
    server.once('exit', (code, signal) => fail(`Xvfb exited early (${signal ?? code})`))
    server.stdio[3]?.on('data', (chunk: Buffer) => {
      announced += chunk.toString()
      if (!announced.includes('\n')) {
        return
      }
      clearTimeout(timer)
      server.removeAllListeners('exit')
      resolve({
        display: `:${announced.trim()}`,
        server,
        stop: () => {
          server.kill('SIGKILL')
        }
      })
    })
  })
}

function spawnFixture(
  electronBinary: string,
  electronArgs: string[],
  env: NodeJS.ProcessEnv,
  timeoutMs: number
): SpawnSyncReturns<string> {
  return spawnSync(electronBinary, electronArgs, { encoding: 'utf8', env, timeout: timeoutMs })
}

/**
 * Runs an Electron fixture and returns the result its script wrote to `resultPath`; on Linux it
 * gets an X server of its own for its whole life. A fixture that fails or outlives the timeout
 * throws with the last step its `mark()` recorded.
 */
export async function runElectronFixture<T>(
  electronBinary: string,
  electronArgs: string[],
  env: NodeJS.ProcessEnv,
  resultPath: string,
  { timeoutMs = FIXTURE_TIMEOUT_MS }: { timeoutMs?: number } = {}
): Promise<T> {
  if (process.platform !== 'linux') {
    const startedAt = Date.now()
    const run = spawnFixture(electronBinary, electronArgs, env, timeoutMs)
    return readFixtureResult<T>(run, resultPath, Date.now() - startedAt)
  }
  const display = await startFixtureDisplay()
  try {
    const startedAt = Date.now()
    const run = spawnFixture(
      electronBinary,
      [...electronArgs, '--no-sandbox'],
      { ...env, DISPLAY: display.display },
      timeoutMs
    )
    return readFixtureResult<T>(run, resultPath, Date.now() - startedAt)
  } finally {
    display.stop()
  }
}
