import { structuredAgentSessionHostTabId } from '../../shared/agent-session/view/structured-agent-session-host-tab-id'
import { randomUUID } from 'node:crypto'
import type { RuntimeMobileSessionAgentTab } from '../../shared/remote-runtime/session-graph/runtime-mobile-session-tab-contracts'
import type { RuntimeMobileSessionTabsResult } from '../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { defaultAgentChatLabel } from '../../shared/agent-session/conversation-naming/agent-session-chat-label'

/** A chat tab's title until Claude names its conversation: the name upstream's renderer opens it with. */
export const DEFAULT_AGENT_SESSION_TAB_TITLE = defaultAgentChatLabel('claude')
/** The default this host saved tabs under before it used upstream's name. */
const LEGACY_CLAUDE_TAB_TITLE = 'Claude'
/** A Codex chat tab's title until Codex names its thread: the name upstream's renderer opens it with. */
export const DEFAULT_CODEX_SESSION_TAB_TITLE = defaultAgentChatLabel('codex')

export type AgentSessionTabAgent = 'claude' | 'codex'

/**
 * The id the window keys a chat's close by. Chats saved under this host's old `chat-<id>` default
 * publish upstream's id, or a frame sent just before a Close brought the closed tab back (ORCA-1775).
 */
export function publishedChatTabId(record: { tabId: string; sessionId: string }): string {
  return record.tabId === `chat-${record.sessionId}`
    ? structuredAgentSessionHostTabId(record.sessionId)
    : record.tabId
}

export function defaultAgentSessionTabTitle(agent: AgentSessionTabAgent): string {
  return agent === 'codex' ? DEFAULT_CODEX_SESSION_TAB_TITLE : DEFAULT_AGENT_SESSION_TAB_TITLE
}

/** Whether the tab still shows the title it opened with, before the agent or person named it. */
export function hasDefaultAgentSessionTabTitle(
  record: Pick<AgentSessionTabRecord, 'agent' | 'title'>
): boolean {
  return record.title === defaultAgentSessionTabTitle(record.agent)
}

/** One host-owned chat tab: what upstream's renderer mirrors and a restart must list again. */
export type AgentSessionTabRecord = {
  tabId: string
  sessionId: string
  worktreeId: string
  /** The folder, repo and account the chat runs under, so a restart can remake it unasked. */
  worktreePath: string
  repoId: string
  claudeAccountId?: string | null
  codexAccountId?: string | null
  agent: AgentSessionTabAgent
  title: string
  /** `'user'` once the person named the chat, so Claude's generated title no longer replaces it. */
  titleSource?: 'user'
  createdAt: number
  /** The agent's own conversation id (Claude's session, Codex's thread); a restart resumes it. */
  providerSessionId?: string | null
  /** The model, effort and Fast the person picked, as the chat's options read them back. */
  picks?: Record<string, string>
}

export type AgentSessionTabPersistence = {
  read: () => string | null
  write: (contents: string) => void
}

const NO_PERSISTENCE: AgentSessionTabPersistence = { read: () => null, write: () => {} }

function isRecord(value: unknown): value is AgentSessionTabRecord {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const record = value as Record<string, unknown>
  return (
    typeof record.tabId === 'string' &&
    typeof record.sessionId === 'string' &&
    typeof record.worktreeId === 'string' &&
    typeof record.worktreePath === 'string' &&
    typeof record.repoId === 'string' &&
    (record.agent === 'claude' || record.agent === 'codex') &&
    typeof record.title === 'string' &&
    typeof record.createdAt === 'number'
  )
}

// Why: a tab saved under the old default would read as named 'Claude' and never take Claude's name.
function withCurrentDefaultTitle(record: AgentSessionTabRecord): AgentSessionTabRecord {
  return record.title === LEGACY_CLAUDE_TAB_TITLE && record.titleSource !== 'user'
    ? { ...record, title: DEFAULT_AGENT_SESSION_TAB_TITLE }
    : record
}

function readRecords(persistence: AgentSessionTabPersistence): AgentSessionTabRecord[] {
  try {
    const parsed: unknown = JSON.parse(persistence.read() ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isRecord).map(withCurrentDefaultTitle) : []
  } catch {
    // Why: a damaged file must not stop the host; its chats only stop being listed.
    return []
  }
}

/**
 * The chat tabs this host owns, by worktree. Upstream's renderer waits for a new chat to appear
 * here and closes the ones this inventory stops listing, so every create and close goes through it.
 */
export class AgentSessionTabInventory {
  // Why per boot: a restarted host must not be fenced as an older publication of the last one.
  private readonly publicationEpoch = `chats-${randomUUID()}`
  private readonly records = new Map<string, AgentSessionTabRecord>()
  private readonly versions = new Map<string, number>()
  private readonly listeners = new Set<(worktreeId: string) => void>()
  private persistence: AgentSessionTabPersistence = NO_PERSISTENCE

  /** Reads the chats a previous run saved, then saves every later change to the same place. */
  attachPersistence(persistence: AgentSessionTabPersistence | null): void {
    this.persistence = persistence ?? NO_PERSISTENCE
    for (const record of readRecords(this.persistence)) {
      if (!this.records.has(record.sessionId)) {
        this.records.set(record.sessionId, record)
        this.bump(record.worktreeId)
      }
    }
  }

  saved(): AgentSessionTabRecord[] {
    return [...this.records.values()]
  }

  record(sessionId: string): AgentSessionTabRecord | undefined {
    return this.records.get(sessionId)
  }

  add(record: AgentSessionTabRecord): void {
    if (this.records.has(record.sessionId)) {
      return
    }
    this.records.set(record.sessionId, record)
    this.changed(record.worktreeId)
  }

  update(
    sessionId: string,
    patch: Partial<Pick<AgentSessionTabRecord, 'title' | 'titleSource' | 'providerSessionId'>>
  ): void {
    const record = this.records.get(sessionId)
    if (!record) {
      return
    }
    const next = { ...record, ...patch }
    if (
      next.title === record.title &&
      next.titleSource === record.titleSource &&
      next.providerSessionId === record.providerSessionId
    ) {
      return
    }
    this.records.set(sessionId, next)
    this.changed(record.worktreeId)
  }

  /** Saves the chat's picks for the next run; the window's tab list does not change. */
  savePicks(sessionId: string, picks: Record<string, string>): void {
    const record = this.records.get(sessionId)
    if (!record) {
      return
    }
    this.records.set(sessionId, { ...record, picks })
    this.persist()
  }

  remove(sessionId: string): boolean {
    const record = this.records.get(sessionId)
    if (!record) {
      return false
    }
    this.records.delete(sessionId)
    this.changed(record.worktreeId)
    return true
  }

  onChanged(listener: (worktreeId: string) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** The worktree's chats as one upstream snapshot; empty once its last chat closed. */
  snapshot(worktreeId: string): RuntimeMobileSessionTabsResult {
    const tabs: RuntimeMobileSessionAgentTab[] = []
    for (const record of this.records.values()) {
      if (record.worktreeId === worktreeId) {
        // Why appendToGroup: the window owns groups and order, so it places a chat the host lists.
        tabs.push({
          type: 'agent-session',
          id: publishedChatTabId(record),
          title: record.title,
          sessionId: record.sessionId,
          agent: record.agent,
          appendToGroup: true,
          isActive: false
        })
      }
    }
    return {
      worktree: worktreeId,
      publicationEpoch: this.publicationEpoch,
      snapshotVersion: this.versions.get(worktreeId) ?? 0,
      activeGroupId: null,
      activeTabId: null,
      activeTabType: null,
      tabs
    }
  }

  /** Every worktree this host has published chats for since it started, closed ones included. */
  snapshots(): RuntimeMobileSessionTabsResult[] {
    return [...this.versions.keys()].map((worktreeId) => this.snapshot(worktreeId))
  }

  private persist(): void {
    try {
      this.persistence.write(JSON.stringify([...this.records.values()]))
    } catch (error) {
      console.warn('[agent-session] saving the chat tab list failed:', error)
    }
  }

  private bump(worktreeId: string): void {
    this.versions.set(worktreeId, (this.versions.get(worktreeId) ?? 0) + 1)
  }

  private changed(worktreeId: string): void {
    this.bump(worktreeId)
    this.persist()
    for (const listener of this.listeners) {
      listener(worktreeId)
    }
  }
}

export const agentSessionTabs = new AgentSessionTabInventory()
