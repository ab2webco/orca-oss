import type { WorkspaceSessionState } from '../../../shared/workspace-session-state-types'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'

/**
 * Holds the sleeping agents of a worktree whose owner the repair changed: under the new owner every
 * one is valid, so opening the project would start them all at once (ORCA-1808). They stay for a
 * by-hand resume.
 */
export function holdSleepingAgents(
  session: WorkspaceSessionState | null | undefined,
  owns: (worktreeId: string) => boolean = () => true
): void {
  const records = session?.sleepingAgentSessionsByPaneKey
  for (const [paneKey, record] of Object.entries(records ?? {})) {
    if (owns(record.worktreeId) && !record.automaticResumeHeld) {
      records![paneKey] = { ...record, automaticResumeHeld: true }
    }
  }
}

/** Holds `repoId`'s sleeping agents in every store, before the repair gives them a new owner. */
export function holdRepoSleepingAgents(state: StoreOwnedPersistedState, repoId: string): void {
  const prefix = `${repoId}::`
  for (const session of [
    state.workspaceSession,
    ...Object.values(state.workspaceSessionsByHostId ?? {})
  ]) {
    holdSleepingAgents(session, (worktreeId) => worktreeId.startsWith(prefix))
  }
}
