import { open, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { isSameWorkspacePath } from './workspace-path-match'

const HEAD_BYTES = 64 * 1024
const MAX_DEPTH = 5

async function rolloutCwd(filePath: string): Promise<string | null> {
  const handle = await open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(HEAD_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0)
    const firstLine = buffer.toString('utf-8', 0, bytesRead).split('\n', 1)[0]
    const meta = JSON.parse(firstLine) as { type?: unknown; payload?: { cwd?: unknown } }
    return meta.type === 'session_meta' && typeof meta.payload?.cwd === 'string'
      ? meta.payload.cwd
      : null
  } catch {
    return null
  } finally {
    await handle.close()
  }
}

async function sweep(dir: string, workspacePath: string, depth: number): Promise<number> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return 0
  }
  let removed = 0
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory() && depth < MAX_DEPTH) {
      removed += await sweep(full, workspacePath, depth + 1)
    } else if (
      entry.isFile() &&
      entry.name.startsWith('rollout-') &&
      entry.name.endsWith('.jsonl')
    ) {
      const cwd = await rolloutCwd(full)
      if (cwd !== null && isSameWorkspacePath(cwd, workspacePath)) {
        try {
          await unlink(full)
          removed += 1
        } catch (error) {
          console.warn('[workspace-history] could not delete a Codex rollout:', error)
        }
      }
    }
  }
  return removed
}

/** Deletes the Codex rollouts whose recorded cwd is exactly this workspace; none elsewhere. */
export async function deleteCodexRolloutsForWorkspace(
  sessionRoots: readonly string[],
  workspacePath: string
): Promise<number> {
  let removed = 0
  for (const root of sessionRoots) {
    removed += await sweep(root, workspacePath, 0)
  }
  return removed
}
