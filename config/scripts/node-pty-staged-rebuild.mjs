import {
  cpSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { basename, dirname, join } from 'node:path'

const STAGING_PREFIX = '.orca-node-pty-rebuild-'
// Why: build/ is the output; prebuilds/ and third_party/ are payloads node-gyp never reads on macOS or Linux.
const SKIPPED_PACKAGE_ENTRIES = new Set(['build', 'prebuilds', 'third_party'])

/**
 * Rebuilds node-pty in a copy beside the live package, then moves each built
 * file over the live one.
 *
 * Why: node-gyp rebuild deletes build/ first, so an in-place rebuild leaves
 * pty.node and spawn-helper missing for seconds and every PTY spawned by a
 * running suite or app fails with ENOENT (ORCA-634). Not for Windows, where a
 * loaded .node file cannot be replaced.
 *
 * `build` receives `{ stagingRoot, stagedDir }`: stagingRoot is a project whose
 * node_modules holds only the copy, stagedDir is the copy itself. The copy sits
 * in the same node_modules as the live package, so node-addon-api resolves and
 * the final renames stay on one filesystem. Return false to skip the install.
 */
export async function rebuildNodePtyStaged(nodePtyDir, build) {
  const liveDir = realpathSync(nodePtyDir)
  const stagingRoot = join(dirname(liveDir), `${STAGING_PREFIX}${process.pid}`)
  const stagedDir = join(stagingRoot, 'node_modules', basename(liveDir))
  removeAbandonedStagingRoots(dirname(liveDir))
  rmSync(stagingRoot, { recursive: true, force: true })
  try {
    cpSync(liveDir, stagedDir, {
      recursive: true,
      filter: (source) =>
        dirname(source) !== liveDir || !SKIPPED_PACKAGE_ENTRIES.has(basename(source))
    })
    writeFileSync(
      join(stagingRoot, 'package.json'),
      `${JSON.stringify({ private: true, dependencies: { [basename(liveDir)]: '*' } })}\n`
    )
    if ((await build({ stagingRoot, stagedDir })) === false) {
      return false
    }
    installStagedNodePtyRelease(
      join(stagedDir, 'build', 'Release'),
      join(liveDir, 'build', 'Release')
    )
    return true
  } finally {
    rmSync(stagingRoot, { recursive: true, force: true })
  }
}

// Why: a run killed by Ctrl-C or SIGTERM skips its finally, so its copy stays until a later run sees its pid is gone.
function removeAbandonedStagingRoots(parentDir) {
  for (const name of readdirSync(parentDir)) {
    const pid = name.startsWith(STAGING_PREFIX) ? name.slice(STAGING_PREFIX.length) : ''
    if (/^[1-9]\d*$/.test(pid) && !isProcessAlive(Number(pid))) {
      rmSync(join(parentDir, name), { recursive: true, force: true })
    }
  }
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // Why: EPERM means the pid exists but belongs to another user.
    return error.code === 'EPERM'
  }
}

export function installStagedNodePtyRelease(stagedReleaseDir, liveReleaseDir) {
  const files = readdirSync(stagedReleaseDir, { withFileTypes: true }).filter((entry) =>
    entry.isFile()
  )
  if (!files.some((entry) => entry.name.endsWith('.node'))) {
    throw new Error(`node-pty rebuild produced no native addon in ${stagedReleaseDir}`)
  }
  mkdirSync(liveReleaseDir, { recursive: true })
  // Why: rename(2) replaces a file in one step, so each live path exists at every instant.
  for (const entry of files) {
    renameSync(join(stagedReleaseDir, entry.name), join(liveReleaseDir, entry.name))
  }
}
