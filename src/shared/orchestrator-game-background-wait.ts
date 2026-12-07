import type { GameAgent } from './orchestrator-game-state'

/** When a member's turn ended with only background work running (ISO), or null when nothing holds it at its prompt (ORCA-1618). */
export function backgroundWaitSinceOf(agent: GameAgent): string | null {
  return agent.backgroundWait && agent.state === 'working' && agent.hookAt !== undefined
    ? new Date(agent.hookAt).toISOString()
    : null
}

export function waitedTextOf(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000))
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

/** The lead's next step for a member idle at its prompt on a background task; null for any other member. */
export function backgroundWaitNextOf(agent: GameAgent, key: string, now: number): string | null {
  const since = backgroundWaitSinceOf(agent)
  if (since === null) {
    return null
  }
  const waited = waitedTextOf(now - Date.parse(since))
  return `at its prompt, waiting on its background task for ${waited}: read its terminal (orca game member ${key}) and nudge it if that wait is stuck`
}
