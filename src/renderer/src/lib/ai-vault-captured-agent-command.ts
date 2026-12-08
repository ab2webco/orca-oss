import type { AiVaultSession } from '../../../shared/ai-vault-types'
import type { SleepingAgentSessionRecord } from '../../../shared/agent-session-resume'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host'
import type { AppState } from '@/store/types'
import {
  getExecutionHostIdForWorktree,
  type WorktreeRuntimeOwnerState
} from '@/lib/worktree-runtime-owner'

export type AiVaultCapturedLaunchState = WorktreeRuntimeOwnerState &
  Partial<Pick<AppState, 'sleepingAgentSessionsByPaneKey'>>

/**
 * The launch command captured for this vault session, e.g. `orca claude-teams …`.
 *
 * Why the provider session id: a vault session comes from a transcript, which never says the pane
 * ran through a wrapper; the sleeping record of the same session is the only link to its launch.
 * Why the host check: a record from another host names a binary that may not exist here.
 */
export function findAiVaultCapturedAgentCommand(
  state: AiVaultCapturedLaunchState,
  session: Pick<AiVaultSession, 'agent' | 'sessionId'> &
    Partial<Pick<AiVaultSession, 'executionHostId'>>
): string | null {
  const sessionHostId = session.executionHostId || LOCAL_EXECUTION_HOST_ID
  let newest: SleepingAgentSessionRecord | null = null
  for (const record of Object.values(state.sleepingAgentSessionsByPaneKey ?? {})) {
    if (
      record.agent !== session.agent ||
      record.providerSession.id !== session.sessionId ||
      !record.launchConfig?.agentCommand?.trim() ||
      getExecutionHostIdForWorktree(state, record.worktreeId) !== sessionHostId
    ) {
      continue
    }
    if (!newest || record.updatedAt > newest.updatedAt) {
      newest = record
    }
  }
  return newest?.launchConfig?.agentCommand?.trim() ?? null
}
