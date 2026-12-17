// ORCA-1718 adaptation: upstream v1.4.309's workspace path lookup only; the launch-target half is not ported.
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { parseWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import type { AppState } from '@/store/types'
import { selectFolderWorkspaceOnHost } from '@/store/folder-workspaces/folder-workspace-record-index'
import { findFirstIndexedWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner-index'
import { getAiVaultResumeWorkspaceExecutionHostId } from '@/lib/agent-session/resume/history/ai-vault-resume-target'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'

type AiVaultTargetWorkspaceState = Pick<
  AppState,
  'worktreesByRepo' | 'folderWorkspaces' | 'repos' | 'projectGroups'
>

export function resolveAiVaultTargetWorkspacePath(
  state: AiVaultTargetWorkspaceState,
  workspaceId: string,
  executionHostId?: ExecutionHostId
): string | null {
  // Why: our paired hosts neither advertise nor serve a chat as a fork source yet, so a runtime
  // workspace is no target and its chats offer no 'Continue in terminal' that would fail.
  const host = executionHostId ?? getAiVaultResumeWorkspaceExecutionHostId(state, workspaceId)
  if (parseExecutionHostId(host)?.kind === 'runtime') {
    return null
  }
  const scope = parseWorkspaceKey(workspaceId)
  if (scope?.type === 'folder') {
    // A paired host and this machine can have the same folder ID at different paths.
    if (executionHostId) {
      return (
        selectFolderWorkspaceOnHost(state, scope.folderWorkspaceId, executionHostId)?.folderPath ??
        null
      )
    }
    return (
      selectFolderWorkspaces(state).find((workspace) => workspace.id === scope.folderWorkspaceId)
        ?.folderPath ?? null
    )
  }
  const worktreeId = scope?.type === 'worktree' ? scope.worktreeId : workspaceId
  return findFirstIndexedWorktree(selectWorktreesByRepo(state), worktreeId)?.path ?? null
}
