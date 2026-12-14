import type { PtySessionListScope } from '../../shared/terminal/pty/lifecycle/pty-listed-session'

export const INVALID_PTY_SESSION_LIST_SCOPE = 'invalid_pty_session_list_scope'

/**
 * Upstream's pty:listSessions scope: omitted lists every host, leniently; a scope names one host,
 * null for this machine, whose failure must reach the caller. Raw unrouted candidates are a
 * Resource Manager diagnostic this build does not offer.
 */
export function parsePtySessionListScope(scope: unknown): PtySessionListScope | undefined {
  if (scope === undefined) {
    return undefined
  }
  if (!scope || typeof scope !== 'object' || !('connectionId' in scope)) {
    throw new Error(INVALID_PTY_SESSION_LIST_SCOPE)
  }
  const { connectionId } = scope
  const includeUnrouted = 'includeUnrouted' in scope ? scope.includeUnrouted : undefined
  if (includeUnrouted !== undefined && includeUnrouted !== false) {
    throw new Error(INVALID_PTY_SESSION_LIST_SCOPE)
  }
  if (connectionId === null) {
    return { connectionId: null }
  }
  if (typeof connectionId !== 'string' || !connectionId.trim()) {
    throw new Error(INVALID_PTY_SESSION_LIST_SCOPE)
  }
  return { connectionId }
}
