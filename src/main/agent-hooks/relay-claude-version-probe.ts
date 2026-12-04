import { execFile } from 'node:child_process'
import { basename } from 'node:path'
import { promisify } from 'node:util'
import { parseClaudeCodeVersion } from '../claude/hook-event-versions'

const execFileAsync = promisify(execFile)
const CLAUDE_VERSION_PROBE_TIMEOUT_MS = 8_000

/**
 * The remote host's `claude --version`, read by the relay on that host (ORCA-1338). Through a login
 * shell because agent PTYs start one, so its profile's PATH finds the same claude. Null on any
 * failure, which keeps the install on the base events every client accepts.
 */
export async function probeRelayClaudeVersion(
  shell: string,
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const name = basename(shell)
    const mode = name === 'sh' || name === 'dash' ? '-c' : '-lc'
    const { stdout } = await execFileAsync(shell, [mode, 'claude --version 2>/dev/null'], {
      encoding: 'utf8',
      timeout: CLAUDE_VERSION_PROBE_TIMEOUT_MS,
      signal
    })
    return parseClaudeCodeVersion(stdout)
  } catch {
    signal?.throwIfAborted()
    return null
  }
}
