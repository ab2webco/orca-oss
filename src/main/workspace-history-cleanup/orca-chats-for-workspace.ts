import type { AgentSessionTabInventory } from '../agent-session-adapter/agent-session-tab-inventory'
import type { ClaudeStructuredSessionRegistry } from '../agent-session-adapter/claude-structured-session-registry'

/** Closes and forgets Orca's own chats of one workspace, matched by its id, never by path prefix. */
export async function deleteOrcaChatsForWorkspace(
  tabs: Pick<AgentSessionTabInventory, 'saved' | 'remove'>,
  registry: Pick<ClaudeStructuredSessionRegistry, 'close'>,
  worktreeId: string
): Promise<number> {
  let removed = 0
  for (const record of tabs.saved()) {
    if (record.worktreeId !== worktreeId) {
      continue
    }
    try {
      await registry.close(record.sessionId)
    } catch (error) {
      console.warn('[workspace-history] closing an Orca chat failed:', error)
    }
    if (tabs.remove(record.sessionId)) {
      removed += 1
    }
  }
  return removed
}
