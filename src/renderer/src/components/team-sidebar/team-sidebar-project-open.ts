import { useAppStore } from '@/store'
import { selectTeamSidebarRow } from './team-sidebar-follow'

/**
 * Opens this computer's repo of a project with no loaded workspace on its main worktree, so the
 * person can start a lead here: Start lead needs an active workspace (ORCA-1808).
 */
export async function openTeamSidebarLocalRepo(repoId: string): Promise<void> {
  const listed = () => useAppStore.getState().worktreesByRepo[repoId] ?? []
  if (listed().length === 0) {
    await useAppStore.getState().fetchWorktrees(repoId)
  }
  const worktree = listed().find((one) => one.isMainWorktree) ?? listed()[0]
  useAppStore.getState().setActiveRepo(repoId)
  selectTeamSidebarRow({ kind: 'project', repoId, worktreeId: worktree?.id ?? null })
}
