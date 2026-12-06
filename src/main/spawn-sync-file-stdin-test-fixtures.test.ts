import { describe, expect, it } from 'vitest'
import { spawnSyncWithFileStdin } from './spawn-sync-file-stdin-test-fixtures'

const STDIN_PROBE = [
  "const fs = require('node:fs')",
  'const stat = fs.fstatSync(0)',
  'process.stdout.write(JSON.stringify({ isFile: stat.isFile(), length: fs.readFileSync(0).length }))'
].join(';')

describe('spawnSyncWithFileStdin', () => {
  // Why: a socket stdin depends on a shutdown wakeup macOS can lose (ORCA-1124); only a
  // regular file reaches EOF without one, so the drain tests must not regress to a pipe.
  it('hands the child its input as a regular file it reads to the end', () => {
    const result = spawnSyncWithFileStdin(
      process.execPath,
      ['-e', STDIN_PROBE],
      Buffer.alloc(1_000_000, 'x'),
      { timeout: 20_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }
    )

    expect(result.error).toBeUndefined()
    expect(result.status, result.stderr.toString()).toBe(0)
    expect(JSON.parse(result.stdout.toString())).toEqual({ isFile: true, length: 1_000_000 })
  })
})
