import type { GameAgent } from '../../shared/orchestrator-game-state'

/** Names each paired-host member's host by its key fingerprint, the one a phone paired with that host holds too. */
export function withRemotePeerFingerprints<S extends { agents: GameAgent[] }>(
  state: S,
  fingerprintOf: (environmentId: string) => string | null
): S {
  const known = new Map<string, string | null>()
  let changed = false
  const agents = state.agents.map((agent) => {
    const environmentId = agent.remote?.environmentId
    if (!agent.remote || !environmentId) {
      return agent
    }
    if (!known.has(environmentId)) {
      known.set(environmentId, fingerprintOf(environmentId))
    }
    const peerFingerprint = known.get(environmentId)
    if (!peerFingerprint) {
      return agent
    }
    changed = true
    return { ...agent, remote: { ...agent.remote, peerFingerprint } }
  })
  return changed ? { ...state, agents } : state
}
