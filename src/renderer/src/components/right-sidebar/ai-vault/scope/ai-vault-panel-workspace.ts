// ORCA-1718 stand-in: upstream's lookup, with the repo read straight from our store.
import type { AppState } from '@/store/types'
import { selectKnownWorktreeById } from '@/store/workspaces/selection/known-worktree-selection'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

/** A Session History panel's workspace; the host matters as worktree ids repeat across hosts. */
export type AiVaultPanelWorkspace = {
  worktreeId: string
  executionHostId?: ExecutionHostId
}

export type AiVaultPanelWorkspaceRows = {
  worktree: ReturnType<typeof selectKnownWorktreeById>
  repo: AppState['repos'][number] | null
}

export function selectAiVaultPanelWorkspace(
  state: AppState,
  workspace: AiVaultPanelWorkspace
): AiVaultPanelWorkspaceRows {
  const worktree = selectKnownWorktreeById(state, workspace.worktreeId, workspace.executionHostId)
  const isActive = workspace.worktreeId === state.activeWorktreeId
  const repoId = isActive ? state.activeRepoId : (worktree?.repoId ?? null)
  return { worktree, repo: state.repos.find((repo) => repo.id === repoId) ?? null }
}
