/** The lead conversation's compactions its host counted from Claude's PostCompact hook (ORCA-1338). */
export type GameLeadCompactions = { sessionId: string; count: number; lastAt: string }

/** The line state, fleet and handoff print; none when the host sent no field (an older host, a member). */
export function leadCompactionsLineOf(
  counted: GameLeadCompactions | null | undefined
): string | null {
  if (counted === undefined) {
    return null
  }
  // Why never 0: a host that saw no PostCompact cannot tell a fresh lead from a hook that never fired.
  if (counted === null) {
    return "Lead compactions: unknown, since no PostCompact hook reached this lead's host for its conversation"
  }
  return `Lead compactions: ${counted.count} in this conversation (${counted.sessionId}), the last at ${counted.lastAt}`
}
