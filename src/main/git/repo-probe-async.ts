import { stat } from 'node:fs/promises'
import { gitExecFileAsync } from './runner'
import {
  acceptGitRepoProbe,
  normalizeGitRepoRootForInputPath,
  scanGitMarkerSync,
  type GitRepoProbeResult
} from './repo'

// Why: same ceiling as the sync probe's execFileSync default, so a hung git is cut off alike.
const GIT_PROBE_TIMEOUT_MS = 15_000

async function revParse(path: string, flag: string): Promise<string> {
  const { stdout } = await gitExecFileAsync(['rev-parse', flag], {
    cwd: path,
    timeout: GIT_PROBE_TIMEOUT_MS
  })
  return stdout.trim()
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

async function probeGitRepoAsync(path: string): Promise<GitRepoProbeResult> {
  let sawFailure = false
  for (const flag of ['--is-inside-work-tree', '--is-bare-repository']) {
    try {
      const answer = await revParse(path, flag)
      if (answer === 'true') {
        return 'repo'
      }
      if (answer !== 'false') {
        return 'indeterminate'
      }
    } catch {
      sawFailure = true
    }
  }
  return sawFailure ? 'indeterminate' : 'not-repo'
}

/** `isGitRepo` without blocking the event loop on git: same flags, same marker fallback. */
export async function isGitRepoAsync(path: string): Promise<boolean> {
  if (!(await isDirectory(path))) {
    return false
  }
  return acceptGitRepoProbe(path, await probeGitRepoAsync(path))
}

/** `getGitRepoRoot` without blocking the event loop on git. */
export async function getGitRepoRootAsync(path: string): Promise<string> {
  if (!(await isDirectory(path))) {
    return path
  }
  try {
    if ((await revParse(path, '--is-inside-work-tree')) === 'true') {
      return normalizeGitRepoRootForInputPath(path, await revParse(path, '--show-toplevel'))
    }
  } catch {
    // Fall through to preserving the original path.
  }
  const markerScan = scanGitMarkerSync(path)
  return markerScan.status === 'valid'
    ? normalizeGitRepoRootForInputPath(path, markerScan.rootPath)
    : path
}
