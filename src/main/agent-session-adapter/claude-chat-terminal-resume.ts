import { claudeSessionIdOf } from './structured-chat-session'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  AiVaultClaudeResumeUniverse,
  AiVaultPrepareSessionResumeResult
} from '../../shared/ai-vault-resume-preparation'
import type { AiVaultPrepareChatForkArgs } from '../../shared/ai-vault/resume/ai-vault-resume-preparation'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host'
import { getSharedClaudeTranscriptsRoot } from '../claude-accounts/shared-transcript-store'
import {
  claudeStructuredSessions,
  type ClaudeStructuredSessionRegistry
} from './claude-structured-session-registry'
import { agentSessionTabs, type AgentSessionTabInventory } from './agent-session-tab-inventory'

export type ClaudeChatTerminalResumeDeps = {
  hasClaudeManagedAccount: (accountId: string) => boolean
  registry?: ClaudeStructuredSessionRegistry
  tabs?: Pick<AgentSessionTabInventory, 'record'>
  transcriptsRoot?: () => string
}

const NOT_ON_HOST = 'This chat has no saved conversation available on this host.'
const NOTHING_SAVED = 'This chat has no saved conversation to copy.'

/** Every Claude account links its transcripts into the shared store, so one lookup finds it. */
async function findSharedTranscript(root: string, claudeSessionId: string): Promise<string | null> {
  const projects = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const project of projects) {
    if (!project.isDirectory() && !project.isSymbolicLink()) {
      continue
    }
    const candidate = join(root, project.name, `${claudeSessionId}.jsonl`)
    const saved = await stat(candidate).catch(() => null)
    if (saved?.isFile() && saved.size > 0) {
      return candidate
    }
  }
  return null
}

/**
 * Upstream v1.4.304's 'Continue in terminal' for one of our structured Claude chats: the chat's
 * conversation, forked in a Claude terminal pane under the account the chat's pane runs as.
 */
export async function prepareClaudeChatTerminalResume(
  args: AiVaultPrepareChatForkArgs,
  deps: ClaudeChatTerminalResumeDeps
): Promise<AiVaultPrepareSessionResumeResult> {
  const registry = deps.registry ?? claudeStructuredSessions
  if (args.executionHostId && args.executionHostId !== LOCAL_EXECUTION_HOST_ID) {
    throw new Error(NOT_ON_HOST)
  }
  const session = registry.get(args.sourceChat.sessionId)
  // Why: a chat restored after a restart learns its Claude id only on its next turn; its saved
  // record already holds that id and the worktree, as the restart resumes from them.
  const record = (deps.tabs ?? agentSessionTabs).record(args.sourceChat.sessionId)
  const saved = record?.agent === 'claude' ? record : undefined
  const worktree =
    registry.worktreeOf(args.sourceChat.sessionId) ??
    (saved
      ? {
          id: saved.worktreeId,
          path: saved.worktreePath,
          repoId: saved.repoId,
          claudeAccountId: saved.claudeAccountId
        }
      : undefined)
  // A slow click must not open a chat that has since left this workspace.
  if (
    (!session && !saved) ||
    !worktree ||
    (worktree.id && worktree.id !== args.sourceChat.workspaceId)
  ) {
    throw new Error(NOT_ON_HOST)
  }
  const claudeSessionId = claudeSessionIdOf(session) ?? saved?.providerSessionId ?? null
  const filePath = claudeSessionId
    ? await findSharedTranscript(
        (deps.transcriptsRoot ?? getSharedClaudeTranscriptsRoot)(),
        claudeSessionId
      )
    : null
  if (!claudeSessionId || !filePath) {
    throw new Error(NOTHING_SAVED)
  }
  const accountId = worktree.claudeAccountId
  const claudeUniverse: AiVaultClaudeResumeUniverse = !accountId
    ? { kind: 'shared-home' }
    : deps.hasClaudeManagedAccount(accountId)
      ? { kind: 'managed-account', accountId }
      : { kind: 'missing-account', accountId }
  return {
    useRealCodexHome: false,
    claudeUniverse,
    cliForkSource: {
      agent: 'claude',
      sourceAgent: 'claude',
      sessionId: claudeSessionId,
      filePath,
      cwd: worktree.path,
      codexHome: null,
      executionHostPlatform: process.platform
    }
  }
}
