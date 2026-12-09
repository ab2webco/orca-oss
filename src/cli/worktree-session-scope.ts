import {
  gameRepoSummaryOf,
  inProjectOf,
  type GameRepoRecord,
  type GameRepoSummary
} from '../shared/orchestrator-game-member-repo-scope'
import type { FolderWorkspace } from '../shared/folder-workspace-types'
import type { OrchestratorGameState } from '../shared/orchestrator-game-state'
import type { Repo } from '../shared/repo-types'
import type { RuntimeWorktreeRecord } from '../shared/runtime-types'
import { getRepoIdFromWorktreeId } from '../shared/worktree/id'
import { parseWorkspaceKey } from '../shared/workspace-scope'
import { RuntimeClient, RuntimeClientError } from './runtime-client'

export const WORKTREE_OUTSIDE_PROJECT = 'worktree_outside_project'

const PERSON_ONLY =
  "An agent session acts only on its own project's worktrees; the person removes others from the Orca Lab app or a shell outside Orca Lab's agent panes."

/** The repos an agent session may act on, on the host the command targets (ORCA-970). */
export type WorktreeSessionScope = {
  project: string
  allows: (repoId: string) => boolean
}

/** The calling agent pane's worktree id; null in a person's own shell, which stays unscoped. */
export function agentSessionWorktreeIdOf(env: NodeJS.ProcessEnv = process.env): string | null {
  const worktreeId = env.ORCA_WORKTREE_ID?.trim()
  if (!worktreeId || !(env.ORCA_AGENT_LAUNCH_TOKEN || env.ORCA_GAME_ROLE)) {
    return null
  }
  return worktreeId
}

async function callerRepoOf(local: RuntimeClient, worktreeId: string): Promise<GameRepoSummary> {
  // Why show first: a folder workspace's id carries no `repo::path` prefix.
  const repoId = await local
    .call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
      worktree: `id:${worktreeId}`
    })
    .then(
      (response) => response.result.worktree.repoId,
      () => getRepoIdFromWorktreeId(worktreeId)
    )
  return await local.call<{ repo: GameRepoRecord }>('repo.show', { repo: `id:${repoId}` }).then(
    (response) => gameRepoSummaryOf(response.result.repo),
    () => {
      throw new RuntimeClientError(
        WORKTREE_OUTSIDE_PROJECT,
        `Orca cannot tell this agent session's project, so it acts on no worktree. ${PERSON_ONLY}`
      )
    }
  )
}

// Why: the renderer sets ORCA_WORKSPACE_ID on every pane, a repo worktree's own id included (ORCA-1658).
function folderWorkspaceIdOf(workspaceId: string | undefined): string | null {
  const value = workspaceId?.trim()
  if (!value) {
    return null
  }
  const scope = parseWorkspaceKey(value)
  if (scope) {
    return scope.type === 'folder' ? scope.folderWorkspaceId : null
  }
  return value.includes('::') ? null : value
}

// Why: a folder workspace has no repo of its own; its project is its project group's repos.
async function folderWorkspaceScopeOf(
  local: RuntimeClient,
  client: RuntimeClient,
  id: string
): Promise<WorktreeSessionScope> {
  const listed = await local.call<{ folderWorkspaces: FolderWorkspace[] }>('folderWorkspace.list')
  const workspace = listed.result.folderWorkspaces.find((one) => one.id === id)
  // Why none on a paired host: a project group id names a group in this Orca's store only.
  const repos =
    workspace && !client.isRemote
      ? (await client.call<{ repos: Repo[] }>('repo.list')).result.repos
      : []
  const allowed = new Set(
    repos.filter((repo) => repo.projectGroupId === workspace?.projectGroupId).map((repo) => repo.id)
  )
  return { project: workspace?.name ?? id, allows: (repoId) => allowed.has(repoId) }
}

/** Null outside an agent pane. A paired host's repos match the caller's by git remote, as in ORCA-1156. */
export async function readWorktreeSessionScope(
  client: RuntimeClient,
  env: NodeJS.ProcessEnv = process.env
): Promise<WorktreeSessionScope | null> {
  const worktreeId = agentSessionWorktreeIdOf(env)
  if (worktreeId === null) {
    return null
  }
  // Why a local client: the caller's pane and orca.yaml live on this Orca, not on the paired host.
  const local = client.isRemote ? new RuntimeClient(undefined, undefined, null, null) : client
  const folderWorkspaceId = folderWorkspaceIdOf(env.ORCA_WORKSPACE_ID)
  if (folderWorkspaceId !== null) {
    return await folderWorkspaceScopeOf(local, client, folderWorkspaceId)
  }
  const lead = await callerRepoOf(local, worktreeId)
  const memberRepos = await local
    .call<OrchestratorGameState>('game.state', {
      worktreeId,
      terminalHandle: env.ORCA_TERMINAL_HANDLE,
      paneKey: env.ORCA_PANE_KEY
    })
    .then(
      (response) => response.result.lead?.memberRepos ?? [],
      () => []
    )
  const repos = (await client.call<{ repos: GameRepoRecord[] }>('repo.list')).result.repos
  const inProject = inProjectOf(lead, client.isRemote ? 'paired' : null, memberRepos)
  const allowed = new Set(
    repos
      .map(gameRepoSummaryOf)
      .filter(inProject)
      .map((repo) => repo.id)
  )
  return { project: lead.displayName, allows: (repoId) => allowed.has(repoId) }
}

export function assertWorktreeInSessionScope(
  scope: WorktreeSessionScope,
  worktree: Pick<RuntimeWorktreeRecord, 'repoId' | 'path'>
): void {
  if (!scope.allows(worktree.repoId)) {
    throw new RuntimeClientError(
      WORKTREE_OUTSIDE_PROJECT,
      `${worktree.path} is outside this agent session's project (${scope.project}). ${PERSON_ONLY}`
    )
  }
}

/** Resolves the selector where the command runs and refuses it outside the session's project. */
export async function assertSelectorInSessionScope(
  client: RuntimeClient,
  selector: string
): Promise<void> {
  const scope = await readWorktreeSessionScope(client)
  if (scope === null) {
    return
  }
  const shown = await client
    .call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
      worktree: selector
    })
    .catch((error: unknown) => {
      // Why: rm still clears a record whose folder is gone, which show no longer resolves.
      const id = selector.startsWith('id:') ? selector.slice('id:'.length) : ''
      if (id.includes('::') && scope.allows(getRepoIdFromWorktreeId(id))) {
        return null
      }
      throw error
    })
  if (shown !== null) {
    assertWorktreeInSessionScope(scope, shown.result.worktree)
  }
}

// Why 200: the host's own default for worktree.list and worktree.ps.
const HOST_DEFAULT_LIMIT = 200

/** The limit to ask the host for: unbounded when scoped, since the host cuts before this filter. */
export const hostLimitOf = (
  scope: WorktreeSessionScope | null,
  limit: number | undefined
): number | undefined => (scope === null ? limit : Number.MAX_SAFE_INTEGER)

/** The session's project rows of a list, re-counted; an unscoped caller gets the list unchanged. */
export function scopedListOf<T extends { worktrees: { repoId: string }[] }>(
  list: T,
  scope: WorktreeSessionScope | null,
  limit = HOST_DEFAULT_LIMIT
): T {
  if (scope === null) {
    return list
  }
  const rows = list.worktrees.filter((row) => scope.allows(row.repoId))
  return {
    ...list,
    worktrees: rows.slice(0, limit),
    totalCount: rows.length,
    truncated: rows.length > limit
  }
}
