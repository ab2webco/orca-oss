import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileAtomically } from '../codex-accounts/fs-utils'

const HISTORY_FILE = 'desktop-chat-creation-history.json'

/**
 * Which chats this desktop created on each paired host, kept until the host is removed: the
 * restart offer for a remote host lists only those, as upstream's does.
 */
export class DesktopChatCreationHistory {
  private readonly byEnvironment = new Map<string, Set<string>>()
  private readonly file: string

  constructor(userDataPath: string) {
    this.file = join(userDataPath, HISTORY_FILE)
    try {
      const saved: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
        for (const [environmentId, ids] of Object.entries(saved)) {
          if (Array.isArray(ids) && ids.every((id) => typeof id === 'string')) {
            this.byEnvironment.set(environmentId, new Set<string>(ids))
          }
        }
      }
    } catch (error) {
      if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) {
        console.warn('[desktop-chat-history] Could not read creation history:', error)
      }
    }
  }

  recordCreate(environmentId: string, method: string, params: unknown): void {
    if (method !== 'agentSession.create' || !params || typeof params !== 'object') {
      return
    }
    const envelope = 'envelope' in params ? params.envelope : undefined
    if (!envelope || typeof envelope !== 'object' || !('sessionId' in envelope)) {
      return
    }
    if (typeof envelope.sessionId !== 'string') {
      return
    }
    const ids = this.byEnvironment.get(environmentId) ?? new Set<string>()
    if (ids.has(envelope.sessionId)) {
      return
    }
    ids.add(envelope.sessionId)
    this.byEnvironment.set(environmentId, ids)
    this.save()
  }

  sessionIds(): string[] {
    return [...new Set([...this.byEnvironment.values()].flatMap((ids) => [...ids]))]
  }

  removeEnvironment(environmentId: string): void {
    if (this.byEnvironment.delete(environmentId)) {
      this.save()
    }
  }

  private save(): void {
    try {
      const snapshot = Object.fromEntries(
        [...this.byEnvironment].map(([id, ids]) => [id, [...ids]])
      )
      writeFileAtomically(this.file, JSON.stringify(snapshot), { mode: 0o600 })
    } catch (error) {
      console.warn('[desktop-chat-history] Could not save creation history:', error)
    }
  }
}

const histories = new Map<string, DesktopChatCreationHistory>()

export function desktopChatCreationHistory(userDataPath: string): DesktopChatCreationHistory {
  let history = histories.get(userDataPath)
  if (!history) {
    history = new DesktopChatCreationHistory(userDataPath)
    histories.set(userDataPath, history)
  }
  return history
}
