import { open, readdir, rm, rmdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { isSameWorkspacePath } from './workspace-path-match'

const HEAD_BYTES = 256 * 1024

/** Claude Code names a project's folder after its cwd with every non-alphanumeric character as "-". */
export function claudeProjectDirName(workspacePath: string): string {
  return workspacePath.replace(/[^a-zA-Z0-9]/g, '-')
}

async function readHead(filePath: string): Promise<string> {
  const handle = await open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(HEAD_BYTES)
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0)
    return buffer.toString('utf-8', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

/** The cwd Claude recorded in the first record that names one; null when none is readable. */
async function transcriptCwd(filePath: string): Promise<string | null> {
  const head = await readHead(filePath)
  for (const line of head.split('\n')) {
    try {
      const cwd = (JSON.parse(line) as { cwd?: unknown }).cwd
      if (typeof cwd === 'string') {
        return cwd
      }
    } catch {
      // Why: the last line of a truncated head is partial; the earlier ones decide.
    }
  }
  return null
}

/**
 * Deletes the Claude Code transcripts whose cwd is exactly this workspace. The project folder's name
 * is only a lookup: two paths can share it, so a transcript goes only when its own cwd matches.
 */
export async function deleteClaudeTranscriptsForWorkspace(
  projectRoots: readonly string[],
  workspacePath: string
): Promise<number> {
  const dirName = claudeProjectDirName(workspacePath)
  let removed = 0
  for (const root of projectRoots) {
    const projectDir = join(root, dirName)
    let entries: string[]
    try {
      entries = await readdir(projectDir)
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.endsWith('.jsonl')) {
        continue
      }
      const file = join(projectDir, entry)
      try {
        const cwd = await transcriptCwd(file)
        if (cwd === null || !isSameWorkspacePath(cwd, workspacePath)) {
          continue
        }
        await unlink(file)
        removed += 1
        // Why: the session's own folder holds its subagent and tool-result files.
        await rm(join(projectDir, entry.slice(0, -'.jsonl'.length)), {
          recursive: true,
          force: true
        })
      } catch (error) {
        console.warn('[workspace-history] could not delete a Claude transcript:', error)
      }
    }
    await removeIfNoTranscriptsLeft(projectDir)
  }
  return removed
}

async function removeIfNoTranscriptsLeft(projectDir: string): Promise<void> {
  try {
    const left = await readdir(projectDir)
    if (left.some((name) => name.endsWith('.jsonl'))) {
      return
    }
    // Why: the index is a rebuildable cache, so an empty project folder may take it along.
    await rm(join(projectDir, 'sessions-index.json'), { force: true })
    await rmdir(projectDir)
  } catch {
    // Why: a folder that still holds something else stays.
  }
}
