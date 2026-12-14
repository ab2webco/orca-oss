import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import { isAbsolute } from 'node:path'

const GETCONF_TIMEOUT_MS = 5_000

let resolved: Promise<string> | null = null

type ReadTempDir = () => Promise<string>

function readGetconfTempDir(): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      '/usr/bin/getconf',
      ['DARWIN_USER_TEMP_DIR'],
      { timeout: GETCONF_TIMEOUT_MS },
      (error, stdout) => (error ? reject(error) : resolve(String(stdout).trim()))
    )
  })
}

/** The real macOS per-user temp root: a custom TMPDIR makes os.tmpdir miss drag-provider files. */
export function getDarwinUserTempDir(
  platform: NodeJS.Platform = process.platform,
  read: ReadTempDir = readGetconfTempDir
): Promise<string> {
  if (platform !== 'darwin') {
    return Promise.resolve(tmpdir())
  }
  resolved ??= read()
    .then((dir) => {
      if (isAbsolute(dir)) {
        return dir
      }
      throw new Error('getconf gave no absolute temp dir')
    })
    .catch(() => {
      // Why not cached: a transient failure must not pin os.tmpdir for the app's lifetime.
      resolved = null
      return tmpdir()
    })
  return resolved
}

export function resetDarwinUserTempDirForTests(): void {
  resolved = null
}
