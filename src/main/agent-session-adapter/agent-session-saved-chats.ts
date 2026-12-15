import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getSharedClaudeTranscriptsRoot } from '../claude-accounts/shared-transcript-store'
import { writeFileAtomically } from '../codex-accounts/fs-utils'
import { agentSessionTabs, type AgentSessionTabInventory } from './agent-session-tab-inventory'
import { agentSessionAdapterServices } from './claude-structured-launch'
import { agentSessionStatus } from './agent-session-status-method'
import { makeCodexStructuredSession } from './codex-chat-create'
import { claudeModelCatalogProbe } from './claude-model-catalog-probe'
import { readClaudeTranscript, type ClaudeTranscriptRecord } from './claude-transcript-history'
import {
  claudeStructuredSessions,
  type ClaudeStructuredSessionRegistry
} from './claude-structured-session-registry'

export function savesClaudeSessionIn(
  tabs: AgentSessionTabInventory,
  sessionId: string
): (claudeSessionId: string) => void {
  return (claudeSessionId) => tabs.update(sessionId, { providerSessionId: claudeSessionId })
}

export function savesPicksIn(
  tabs: AgentSessionTabInventory,
  sessionId: string
): (picks: Record<string, string>) => void {
  return (picks) => tabs.savePicks(sessionId, picks)
}

type ReadClaudeTranscript = (
  claudeSessionId: string,
  claudeAccountId: string | null
) => Promise<ClaudeTranscriptRecord[]>

/**
 * The shared store, else the chat's own account folder: an account whose `projects` was already a
 * link elsewhere is never linked to the store, so Claude saves that chat where its link points.
 */
const readSavedClaudeTranscript: ReadClaudeTranscript = async (
  claudeSessionId,
  claudeAccountId
) => {
  const shared = await readClaudeTranscript(getSharedClaudeTranscriptsRoot(), claudeSessionId)
  if (shared.length > 0) {
    return shared
  }
  const configDir = agentSessionAdapterServices().claudeConfigDir(claudeAccountId)
  return configDir ? readClaudeTranscript(join(configDir, 'projects'), claudeSessionId) : []
}

/**
 * Puts the chats an earlier run saved back in the registry, so upstream's window mirrors and
 * reopens them with their saved conversation. None starts Claude until its next turn, which resumes it.
 */
export function restoreSavedChats(
  tabs: AgentSessionTabInventory = agentSessionTabs,
  registry: ClaudeStructuredSessionRegistry = claudeStructuredSessions,
  readTranscript: ReadClaudeTranscript = readSavedClaudeTranscript
): void {
  for (const record of tabs.saved()) {
    if (record.agent === 'codex') {
      // Why no read now: its saved turns come from Codex when a window first shows the chat.
      registry.createWith(
        record.sessionId,
        { path: record.worktreePath, repoId: record.repoId },
        () =>
          makeCodexStructuredSession(
            record.sessionId,
            {
              id: record.worktreeId,
              path: record.worktreePath,
              repoId: record.repoId,
              codexAccountId: record.codexAccountId ?? null
            },
            tabs,
            record.providerSessionId ?? null
          )
      )
      continue
    }
    const { session } = registry.create(
      record.sessionId,
      {
        id: record.worktreeId,
        path: record.worktreePath,
        repoId: record.repoId,
        claudeAccountId: record.claudeAccountId ?? null
      },
      {
        resumeFrom: record.providerSessionId ?? null,
        onClaudeSession: savesClaudeSessionIn(tabs, record.sessionId),
        ...(record.picks ? { picks: record.picks } : {}),
        onPicks: savesPicksIn(tabs, record.sessionId),
        accountModels: () => claudeModelCatalogProbe.savedListing()
      }
    )
    // Why caught: an unreadable transcript leaves the chat empty, and it still resumes on send.
    void session
      .restoreHistory((claudeSessionId) =>
        readTranscript(claudeSessionId, record.claudeAccountId ?? null)
      )
      .catch(() => {})
  }
}

/** Saves the host's chat tabs under userData and brings back the ones the last run left open. */
export function attachSavedChats(userDataPath: string): void {
  const filePath = join(userDataPath, 'agent-session-tabs.json')
  agentSessionTabs.attachPersistence({
    read: () => (existsSync(filePath) ? readFileSync(filePath, 'utf-8') : null),
    write: (contents) => writeFileAtomically(filePath, contents)
  })
  restoreSavedChats()
  // Why now: a chat's name is read and saved even before a window subscribes.
  agentSessionStatus.start()
}
