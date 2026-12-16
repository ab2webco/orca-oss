import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Repo } from '../../shared/types'
import type { WorkspaceChatHistorySettings } from '../../shared/settings/workspace-chat-history-settings'
import { parseExecutionHostId } from '../../shared/execution-host'
import { splitWorktreeIdForFilesystem } from '../../shared/worktree/id'
import { agentSessionTabs } from '../agent-session-adapter/agent-session-tab-inventory'
import { claudeStructuredSessions } from '../agent-session-adapter/claude-structured-session-registry'
import { getSharedClaudeTranscriptsRoot } from '../claude-accounts/shared-transcript-store'
import { resolveOrcaManagedCodexHomePath } from '../codex/codex-home-paths'
import {
  deleteOrcaChatsForWorkspace,
  deleteWorkspaceHistory,
  pathExists
} from './delete-workspace-history'

type RemovalStore = {
  // Why object: a runtime's narrower settings type omits these host-owned keys though the file holds them.
  getSettings(): object
  getRepo(repoId: string): Repo | undefined
}

function uniq(values: string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) === index)
}

function codexSessionRoots(): string[] {
  const homes = [
    resolveOrcaManagedCodexHomePath(),
    process.env.CODEX_HOME?.trim() || join(homedir(), '.codex')
  ]
  return uniq(homes.flatMap((home) => [join(home, 'sessions'), join(home, 'archived_sessions')]))
}

/**
 * Called when a workspace's record is removed. Fire and forget: deleting history never holds up
 * or fails the removal, and a failure only logs.
 */
export function deleteHistoryOfRemovedWorkspace(
  store: RemovalStore,
  worktreeId: string,
  hostId: string | undefined
): void {
  const parsed = splitWorktreeIdForFilesystem(worktreeId)
  if (!parsed) {
    return
  }
  const settings: WorkspaceChatHistorySettings = store.getSettings()
  const repo = store.getRepo(parsed.repoId)
  const host = parseExecutionHostId(hostId)
  const onThisHost = !repo?.connectionId?.trim() && (host === null || host.kind === 'local')
  void deleteWorkspaceHistory(
    {
      worktreeId,
      worktreePath: parsed.worktreePath,
      onThisHost,
      deleteOrcaChats: settings.deleteOrcaChatsWithWorkspace === true,
      deleteAgentTranscripts: settings.deleteAgentTranscriptsWithWorkspace === true
    },
    {
      folderExists: pathExists,
      deleteOrcaChats: (id) =>
        deleteOrcaChatsForWorkspace(agentSessionTabs, claudeStructuredSessions, id),
      claudeProjectRoots: () =>
        uniq([getSharedClaudeTranscriptsRoot(), join(homedir(), '.claude', 'projects')]),
      codexSessionRoots
    }
  )
    .then((result) => {
      if (result.outcome === 'not-on-this-host') {
        console.warn(`[workspace-history] ${worktreeId} is on another host; its history was kept`)
      }
    })
    .catch((error) => console.warn('[workspace-history] cleanup failed:', error))
}
