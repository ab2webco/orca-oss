import { useLayoutEffect } from 'react'
import { create } from 'zustand'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { getWorktreeExecutionHostId, type ExecutionHostId } from '../../../../shared/execution-host'
import { teamSidebarLeadSources } from '@/components/team-sidebar/team-sidebar-leads'

/** The lead registry a workspace's lead registers in: its paired host's, else this computer's (ORCA-1746). */
export function leadSourceOfHost(hostId: ExecutionHostId): string {
  return teamSidebarLeadSources([hostId])[0]
}

/**
 * Each workspace the one list draws, with the lead registry its lead registers in; null while the list
 * is not mounted. Why drawn, not known: a folded project or a filter hides a card, and its lead must
 * then stay in Other leads instead of vanishing (ORCA-1783).
 */
export const useSidebarListedWorktreesStore = create<{
  sources: ReadonlyMap<string, ReadonlySet<string>> | null
}>(() => ({ sources: null }))

/** Why every copy: the same worktree id can live on this computer and on a paired host at once. */
export function listedWorktreeSources(
  ids: readonly string[],
  state: Pick<AppState, 'repos' | 'worktreesByRepo'>
): Map<string, Set<string>> {
  const wanted = new Set(ids)
  const repoById = new Map(state.repos.map((repo) => [repo.id, repo]))
  const sources = new Map<string, Set<string>>()
  for (const [repoId, worktrees] of Object.entries(state.worktreesByRepo)) {
    for (const worktree of worktrees) {
      if (wanted.has(worktree.id)) {
        const source = leadSourceOfHost(getWorktreeExecutionHostId(worktree, repoById.get(repoId)))
        sources.set(worktree.id, (sources.get(worktree.id) ?? new Set()).add(source))
      }
    }
  }
  return sources
}

export function usePublishListedWorktrees(ids: readonly string[]): void {
  useLayoutEffect(() => {
    const sources = listedWorktreeSources(ids, useAppStore.getState())
    useSidebarListedWorktreesStore.setState({ sources })
    return () => useSidebarListedWorktreesStore.setState({ sources: null })
  }, [ids])
}
