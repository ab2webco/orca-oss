// ORCA-1718 stand-in: upstream's options shape over our sidebar's visible-worktree filter.
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { Repo as OurRepo } from '../../../../../../shared/repo-types'
import type { HiddenProjects } from '../../../../../../shared/project/catalog/hidden-projects'
import type { TerminalTab } from '../../../../../../shared/workspace-layout/terminal-tab-types'
import type { WorktreeLineage } from '../../../../../../shared/worktree/lineage-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type {
  ExecutionHostId,
  ExecutionHostScope
} from '../../../../../../shared/execution-host/execution-host'
import type { SidebarLineageParentIdentities } from '../../../../../../shared/sidebar-list/lineage/worktree-lineage-projection'
import { computeVisibleWorktreeIds as computeOurVisibleWorktreeIds } from '@/components/sidebar/visible-worktrees'

export type VisibleWorktreeOptions = {
  filterRepoIds: readonly string[]
  showSleepingWorkspaces: boolean
  tabsByWorktree: Record<string, Pick<TerminalTab, 'id'>[]> | null
  ptyIdsByTabId: Record<string, string[]> | null
  browserTabsByWorktree?: Record<string, { id: string }[]> | null
  worktreeIdsWithLiveAgent: ReadonlySet<string>
  worktreeIdsWithStructuredChat?: ReadonlySet<string>
  hideDefaultBranchWorkspace: boolean
  hideAutomationGeneratedWorkspaces: boolean
  hideCliCreatedWorkspaces: boolean
  hideDetachedHeadWorkspaces: boolean
  hideWorkspacesFromOtherDevices: boolean
  pairedDeviceIdsByEnvironment: ReadonlyMap<string, string>
  alwaysShowDefaultBranchWorkspace?: boolean
  repoMap: Map<string, Repo>
  hiddenProjects: HiddenProjects
  workspaceHostScope: ExecutionHostScope
  visibleWorkspaceHostIds?: readonly ExecutionHostId[] | null
  defaultHostId: ExecutionHostId
  worktreeLineageById: Record<string, WorktreeLineage>
  lineageParentIdentities?: SidebarLineageParentIdentities
  injectLineageAncestors?: boolean
  preserveLineageParentOrder?: boolean
  forcedVisibleWorktreeIds?: readonly string[]
  sortedByHostIdentity?: boolean
  sleepingSweepExemptWorktreeIds?: ReadonlySet<string>
  botListedWorktreeIdentities?: ReadonlySet<string>
}

// Our filter ignores the upstream-only options (hidden projects, bots, host-identity sort keys).
export function computeVisibleWorktreeIds(
  worktreesByRepo: Record<string, Worktree[]>,
  sortedKeys: readonly string[],
  opts: VisibleWorktreeOptions
): string[] {
  return computeOurVisibleWorktreeIds(worktreesByRepo, [...sortedKeys], {
    ...opts,
    repoMap: toOurRepoMap(opts.repoMap)
  })
}

// Our filter reads only a repo's host owner, so copy just that; upstream's Repo carries wider nested shapes.
function toOurRepoMap(repoMap: Map<string, Repo>): Map<string, OurRepo> {
  const out = new Map<string, OurRepo>()
  for (const [id, repo] of repoMap) {
    out.set(id, {
      id: repo.id,
      path: repo.path,
      displayName: repo.displayName,
      badgeColor: repo.badgeColor,
      addedAt: repo.addedAt,
      connectionId: repo.connectionId,
      executionHostId: repo.executionHostId
    })
  }
  return out
}
