import { access } from 'node:fs/promises'
import { deleteClaudeTranscriptsForWorkspace } from './claude-transcripts-for-workspace'
import { deleteCodexRolloutsForWorkspace } from './codex-rollouts-for-workspace'
import { deleteOrcaChatsForWorkspace } from './orca-chats-for-workspace'

export type WorkspaceHistoryCleanupInput = {
  worktreeId: string
  worktreePath: string
  /** False for an SSH or remote-runtime workspace: its folder and history live on another host. */
  onThisHost: boolean
  deleteOrcaChats: boolean
  deleteAgentTranscripts: boolean
}

export type WorkspaceHistoryCleanupDeps = {
  folderExists: (path: string) => Promise<boolean>
  deleteOrcaChats: (worktreeId: string) => Promise<number>
  claudeProjectRoots: () => string[]
  codexSessionRoots: () => string[]
}

export type WorkspaceHistoryCleanupResult =
  | { outcome: 'off' | 'kept-folder-exists' }
  | { outcome: 'not-on-this-host' }
  | { outcome: 'deleted'; orcaChats: number; claudeTranscripts: number; codexRollouts: number }

export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch (error) {
    // Why: fail closed. Only a missing path means gone; EACCES or an unmounted drive may hide a live folder.
    const code = (error as NodeJS.ErrnoException).code
    return code !== 'ENOENT' && code !== 'ENOTDIR'
  }
}

/**
 * Removes a deleted workspace's chat history, each kind only when its switch is on. The folder must
 * be gone: a workspace that was only forgotten, or a folder another workspace still uses, keeps it.
 */
export async function deleteWorkspaceHistory(
  input: WorkspaceHistoryCleanupInput,
  deps: WorkspaceHistoryCleanupDeps
): Promise<WorkspaceHistoryCleanupResult> {
  if (!input.deleteOrcaChats && !input.deleteAgentTranscripts) {
    return { outcome: 'off' }
  }
  if (!input.onThisHost) {
    // Why: this process cannot read that host's transcripts, so it removes nothing there.
    return { outcome: 'not-on-this-host' }
  }
  if (await deps.folderExists(input.worktreePath)) {
    return { outcome: 'kept-folder-exists' }
  }
  const orcaChats = input.deleteOrcaChats ? await deps.deleteOrcaChats(input.worktreeId) : 0
  const claudeTranscripts = input.deleteAgentTranscripts
    ? await deleteClaudeTranscriptsForWorkspace(deps.claudeProjectRoots(), input.worktreePath)
    : 0
  const codexRollouts = input.deleteAgentTranscripts
    ? await deleteCodexRolloutsForWorkspace(deps.codexSessionRoots(), input.worktreePath)
    : 0
  return { outcome: 'deleted', orcaChats, claudeTranscripts, codexRollouts }
}

export { deleteOrcaChatsForWorkspace }
