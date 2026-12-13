import { spawn } from 'node:child_process'

// Why the preload: ESM's node:process import leaves fd 0 non-blocking, so a sync read of a pipe
// not yet written throws EAGAIN; any script whose imports reach it hits that, so every script is
// tested in that state rather than only those whose import graph happens to reach it today.
const NON_BLOCKING_STDIN = 'data:text/javascript,import "node:process"'

/** Runs a script whose stdin arrives `delayMs` after it started, as on a loaded machine. */
export async function spawnWithLateStdin(args, input, { cwd, env, delayMs = 500 } = {}) {
  const child = spawn(process.execPath, ['--import', NON_BLOCKING_STDIN, ...args], {
    cwd,
    env,
    stdio: ['pipe', 'pipe', 'pipe']
  })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk) => {
    stdout += chunk
  })
  child.stderr.on('data', (chunk) => {
    stderr += chunk
  })
  // A script that exits before reading makes this write fail with EPIPE; the exit code tells.
  child.stdin.on('error', () => {})
  const exited = new Promise((done) => child.on('close', (status) => done(status)))
  await new Promise((done) => setTimeout(done, delayMs))
  child.stdin.end(input)
  const status = await exited
  return { status, stdout, stderr }
}
