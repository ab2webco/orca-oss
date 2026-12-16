// Ours at upstream's path: this build has no Orca Cloud team sign-in, so no team governs agent CLI
// updates. Every host is a member that chooses for itself, and the policy never changes.
import type { AgentCliPolicy } from '../../../shared/updater/agent-cli-update-mode'
import type { OrcaCloudCapabilities } from '../../../shared/orca-profiles/orca-cloud-capabilities'

const fence = Object.freeze({ policy: 'member' as const })

export function getActiveAgentCliPolicy(): AgentCliPolicy {
  return 'member'
}

/** Compared by identity: a later capture differs only when the policy changed, which it never does here. */
export function captureAgentCliPolicy(): typeof fence {
  return fence
}

export function getActivePolicyRefreshState(): 'governed' | 'member' | 'personal' | undefined {
  return undefined
}

export function getActiveTeamCapabilities(): OrcaCloudCapabilities | undefined {
  return undefined
}

export function isActiveManagedAuthBlocked(): boolean {
  return false
}

export function onTeamCapabilitiesInvalidated(_listener: () => void): () => void {
  return () => {}
}
