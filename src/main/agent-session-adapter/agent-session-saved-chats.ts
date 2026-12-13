import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomically } from '../codex-accounts/fs-utils'
import { agentSessionTabs, type AgentSessionTabInventory } from './agent-session-tab-inventory'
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

/**
 * Puts the chats an earlier run saved back in the registry, so upstream's window mirrors and
 * reopens them. None starts Claude until its next turn, which resumes the saved conversation.
 */
export function restoreSavedChats(
  tabs: AgentSessionTabInventory = agentSessionTabs,
  registry: ClaudeStructuredSessionRegistry = claudeStructuredSessions
): void {
  for (const record of tabs.saved()) {
    registry.create(
      record.sessionId,
      {
        id: record.worktreeId,
        path: record.worktreePath,
        repoId: record.repoId,
        claudeAccountId: record.claudeAccountId ?? null
      },
      {
        resumeFrom: record.providerSessionId ?? null,
        onClaudeSession: savesClaudeSessionIn(tabs, record.sessionId)
      }
    )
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
}
