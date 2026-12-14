// ORCA-1718 stand-in: only upstream's workspace activation, which the History reveal path reuses.
import { activateAndRevealWorkspace } from '@/lib/workspace/activation/worktree-activation'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

export function activateAiVaultResumeWorkspace(
  workspaceId: string,
  executionHostId?: ExecutionHostId
): boolean {
  return (
    activateAndRevealWorkspace(workspaceId, executionHostId ? { executionHostId } : undefined) !==
    false
  )
}
