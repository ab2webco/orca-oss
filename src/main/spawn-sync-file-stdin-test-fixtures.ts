import { spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type FileStdinSpawnOptions = {
  timeout: number
  env?: NodeJS.ProcessEnv
}

// Why: spawnSync's `input` goes through a socketpair it ends with shutdown(SHUT_WR), and on
// macOS a child already blocked in read() can miss that wakeup and wait for EOF forever
// (~1 in 10,000 once the input passes the 8 KB socket buffer, ORCA-1124). A regular file
// needs no wakeup: read() returns 0 at its end.
export function spawnSyncWithFileStdin(
  command: string,
  args: string[],
  input: Buffer | string,
  options: FileStdinSpawnOptions
): SpawnSyncReturns<Buffer> {
  const dir = mkdtempSync(join(tmpdir(), 'orca-spawn-stdin-'))
  const inputPath = join(dir, 'stdin')
  writeFileSync(inputPath, input)
  const fd = openSync(inputPath, 'r')
  try {
    return spawnSync(command, args, { ...options, stdio: [fd, 'pipe', 'pipe'] })
  } finally {
    closeSync(fd)
    rmSync(dir, { recursive: true, force: true })
  }
}
