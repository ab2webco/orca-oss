import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const POLLER = `
const { existsSync, writeFileSync } = require('node:fs')
const [readyFile, stopFile, ...paths] = process.argv.slice(1)
const pause = new Int32Array(new SharedArrayBuffer(4))
const missing = new Set()
let polls = 0
writeFileSync(readyFile, '')
while (!existsSync(stopFile)) {
  for (const path of paths) {
    if (!existsSync(path)) missing.add(path)
  }
  polls++
  Atomics.wait(pause, 0, 0, 1)
}
process.stdout.write(JSON.stringify({ polls, missing: [...missing] }))
`

/**
 * Polls `paths` from a separate process, so it keeps watching while the test
 * blocks in spawnSync. `stop()` resolves to the poll count and every path that
 * was ever missing.
 */
export async function watchPathPresence(paths) {
  const dir = mkdtempSync(join(tmpdir(), 'orca-path-presence-'))
  const readyFile = join(dir, 'ready')
  const stopFile = join(dir, 'stop')
  const child = spawn(process.execPath, ['-e', POLLER, readyFile, stopFile, ...paths], {
    stdio: ['ignore', 'pipe', 'inherit']
  })
  let output = ''
  child.stdout.on('data', (chunk) => {
    output += chunk
  })
  // Why: 'close', not 'exit': exit can fire before the child's stdout is drained.
  const exited = once(child, 'close')
  while (!existsSync(readyFile)) {
    if (child.exitCode !== null) {
      throw new Error(`path presence poller exited early with ${child.exitCode}`)
    }
    await sleep(5)
  }
  return {
    async stop() {
      writeFileSync(stopFile, '')
      await exited
      rmSync(dir, { recursive: true, force: true })
      return JSON.parse(output)
    }
  }
}
