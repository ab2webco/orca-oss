// Why its own file: the terminal daemon needs this one name, and importing it from protocol-version
// made every app-only capability part of the daemon's code fingerprint (ORCA-1766).
export const AGENT_SESSION_HOST_AUTHORITY_RUNTIME_CAPABILITY =
  'agent-session.host-authority.v1' as const
