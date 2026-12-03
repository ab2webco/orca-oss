import { parseAgentHookJson } from '../../shared/agent-hook-listener'

/** One compaction of a Claude conversation, read from its PostCompact hook (ORCA-1338). */
export type ClaudeCompaction = { paneKey: string; sessionId: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const trimmed = (value: unknown): string | null =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : null

function payloadOf(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string') {
    return isRecord(raw) ? raw : null
  }
  try {
    const parsed = parseAgentHookJson(raw)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

/**
 * A local hook body's compaction. Read before the status gate, which drops a PostCompact with no
 * PreCompact before it, as every automatic one is here since Orca installs no PreCompact.
 */
export function claudeCompactionOfHookBody(body: unknown): ClaudeCompaction | null {
  if (!isRecord(body)) {
    return null
  }
  const payload = payloadOf(body.payload)
  const paneKey = trimmed(body.paneKey)
  const eventName =
    trimmed(body.hook_event_name) ??
    trimmed(body.hookEventName) ??
    trimmed(payload?.hook_event_name)
  const sessionId = trimmed(payload?.session_id)
  return paneKey && sessionId && eventName === 'PostCompact' ? { paneKey, sessionId } : null
}

/** A relayed hook's compaction; a replay after a reconnect repeats one already counted. */
export function claudeCompactionOfRelayed(
  envelope: {
    source?: unknown
    hookEventName?: string
    isReplay?: boolean
    providerSession?: unknown
  },
  paneKey: string
): ClaudeCompaction | null {
  if (
    envelope.source !== 'claude' ||
    envelope.hookEventName !== 'PostCompact' ||
    envelope.isReplay === true ||
    !isRecord(envelope.providerSession)
  ) {
    return null
  }
  const sessionId = trimmed(envelope.providerSession.id)
  return sessionId ? { paneKey, sessionId } : null
}
