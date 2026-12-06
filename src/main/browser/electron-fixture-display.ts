import { spawn, spawnSync, type ChildProcess, type SpawnSyncReturns } from 'node:child_process'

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

/** Runs an Electron fixture; on Linux it gets an X server of its own for its whole life. */
export async function runElectronFixture(
  electronBinary: string,
  electronArgs: string[],
  env: NodeJS.ProcessEnv
): Promise<SpawnSyncReturns<string>> {
  if (process.platform !== 'linux') {
    return spawnSync(electronBinary, electronArgs, {
      encoding: 'utf8',
      env,
      timeout: FIXTURE_TIMEOUT_MS
    })
  }
  const display = await startFixtureDisplay()
  try {
    return spawnSync(electronBinary, [...electronArgs, '--no-sandbox'], {
      encoding: 'utf8',
      env: { ...env, DISPLAY: display.display },
      timeout: FIXTURE_TIMEOUT_MS
    })
  } finally {
    display.stop()
  }
}
