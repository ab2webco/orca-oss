import type { AgentSessionMutationResult } from '../../shared/agent-session/agent-session-wire'
import type { AgentSessionWireRefusal } from '../../shared/agent-session/failures/agent-session-wire-refusals'
import type { ClaudeStructuredSession } from './claude-structured-session'

export type Refused = { ok: false; refusal: AgentSessionWireRefusal }

export function refused(
  message: string,
  code: AgentSessionWireRefusal['code'] = 'structured_agent_session_unsupported'
): Refused {
  return { ok: false, refusal: { code, message } as AgentSessionWireRefusal }
}

export function unknownSession(sessionId: string): Refused {
  return refused(`No structured chat ${sessionId} is open on this host.`)
}

export function done<T>(
  session: ClaudeStructuredSession,
  value: T,
  replayed = false
): AgentSessionMutationResult<T> {
  return { ok: true, replayed, fence: session.fence, cursor: session.store.cursor, value }
}
