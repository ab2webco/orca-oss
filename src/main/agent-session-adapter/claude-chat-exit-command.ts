import { BrowserWindow } from 'electron'
import type { AgentSessionTabInventory } from './agent-session-tab-inventory'
import type { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'
import { CodexStructuredSession } from './codex-structured-session'

const EXIT_COMMANDS: ReadonlySet<string> = new Set(['/exit', '/quit'])

/**
 * Whether a send to a structured Claude chat is `/exit` or `/quit`. The CLI behind the SDK answers
 * them with "isn't available in this environment", so the host ends the chat itself.
 */
export function isClaudeChatExitCommand(
  blocks: readonly ({ type: 'text'; text: string } | { type: string })[]
): boolean {
  if (blocks.length !== 1) {
    return false
  }
  const [block] = blocks
  return block.type === 'text' && 'text' in block
    ? EXIT_COMMANDS.has(block.text.trim().toLowerCase())
    : false
}

/** The worktree of a Claude chat this host holds, live or restored from its saved record; Codex and unknown chats have none. */
export function claudeChatWorktreeId(
  registry: Pick<ClaudeStructuredSessionRegistry, 'get' | 'worktreeOf'>,
  tabs: Pick<AgentSessionTabInventory, 'record'>,
  sessionId: string
): string | undefined {
  const session = registry.get(sessionId)
  const record = tabs.record(sessionId)
  if (session instanceof CodexStructuredSession || (record && record.agent !== 'claude')) {
    return undefined
  }
  return session || record ? (registry.worktreeOf(sessionId)?.id ?? record?.worktreeId) : undefined
}

export type ClaudeChatExitDeps = {
  /** Ends the session on the host and drops it from the tab inventory, as agentSession.close does. */
  closeSession: (sessionId: string) => Promise<void>
  /** Asks the windows to close the chat's tab. */
  closeTab: (sessionId: string, worktreeId: string) => void
}

export function closeChatTabInWindows(sessionId: string, worktreeId: string): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      // The window matches a session tab by its entity id, which is the chat's session id.
      window.webContents.send('ui:closeSessionTab', { tabId: sessionId, worktreeId })
    }
  }
}

export async function endClaudeChatFromExitCommand(
  sessionId: string,
  worktreeId: string,
  deps: ClaudeChatExitDeps
): Promise<void> {
  // Why the host first: a window re-reading the inventory while it still lists the chat reopens its tab.
  await deps.closeSession(sessionId)
  deps.closeTab(sessionId, worktreeId)
}
