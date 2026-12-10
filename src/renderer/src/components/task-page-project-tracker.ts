import {
  resolveOrchestratorGameIntegrations,
  type OrchestratorGameLayer
} from '../../../shared/orchestrator-game-config'
import type { GameTodoProvider } from '../../../shared/orchestrator-game-project-work'
import type { PlaneWorkspace, PlaneWorkspaceSelection } from '../../../shared/plane-types'
import {
  resolveInitialPlaneProjectId,
  resolvePlaneWorkspaceIdForSlug,
  type PlaneDefaultSelection
} from './task-page-plane-scope'

/** The tracker a project set up for its tickets; `project` is null when it names none or several. */
export type ProjectTracker = {
  provider: GameTodoProvider
  project: string | null
  workspace: string | null
}

/**
 * The tracker Tasks opens on for a project (ORCA-1688): its `orchestratorGame.todo` from Settings,
 * orca.yaml or this machine, else the Plane project linked to the repo, the same sources the
 * Team panel's To Do reads.
 */
export function projectTrackerOf(args: {
  repoId: string | null
  layers: {
    global?: OrchestratorGameLayer
    project?: OrchestratorGameLayer
    local?: OrchestratorGameLayer
  }
  planeProjectRepoLinks: Record<string, string> | null | undefined
}): ProjectTracker | null {
  if (!args.repoId) {
    return null
  }
  const todo = resolveOrchestratorGameIntegrations(args.layers).todo
  if (todo === 'off') {
    return null
  }
  if (todo) {
    const projects = typeof todo.project === 'string' ? [todo.project] : (todo.project ?? [])
    return {
      provider: todo.provider,
      project: projects.length === 1 ? projects[0] : null,
      workspace: todo.workspace ?? null
    }
  }
  const linked = Object.entries(args.planeProjectRepoLinks ?? {}).find(
    ([, repoId]) => repoId === args.repoId
  )?.[0]
  return linked ? { provider: 'plane', project: linked, workspace: null } : null
}

/**
 * The Plane scope a fresh Tasks session starts on: the project's own Plane project first, then a
 * project switched to earlier in the session, then Settings' default, and "all" only last.
 */
export function resolveTaskPagePlaneSeed(args: {
  tracker: ProjectTracker | null
  resumeProjectId: string | null
  defaultSelection: PlaneDefaultSelection
  workspaces: readonly Pick<PlaneWorkspace, 'id' | 'workspaceSlug'>[]
  selectedWorkspaceId: PlaneWorkspaceSelection | null
}): { workspaceId: string | null; projectId: string } {
  const { tracker, workspaces, selectedWorkspaceId } = args
  const single = selectedWorkspaceId && selectedWorkspaceId !== 'all' ? selectedWorkspaceId : null
  if (tracker?.provider === 'plane' && tracker.project) {
    // Why the slug must match: a project id from a workspace Orca is not signed in to matches nothing.
    const workspaceId = tracker.workspace
      ? resolvePlaneWorkspaceIdForSlug(workspaces, tracker.workspace)
      : (single ?? (workspaces.length === 1 ? workspaces[0].id : null))
    if (workspaceId) {
      return { workspaceId, projectId: tracker.project }
    }
  }
  if (args.resumeProjectId) {
    return { workspaceId: null, projectId: args.resumeProjectId }
  }
  const workspaceId = resolvePlaneWorkspaceIdForSlug(
    workspaces,
    args.defaultSelection?.workspaceSlug
  )
  return {
    workspaceId,
    projectId: resolveInitialPlaneProjectId(
      workspaces,
      workspaceId ?? selectedWorkspaceId,
      args.defaultSelection
    )
  }
}

/** The repo a Plane ticket launches into: the one its project last launched into, else this project. */
export function launchRepoIdForPlaneProject(args: {
  planeProjectId: string
  planeProjectRepoLinks: Record<string, string> | null | undefined
  tracker: ProjectTracker | null
  trackerRepoId: string | null
}): string | null {
  const linked = args.planeProjectRepoLinks?.[args.planeProjectId]
  if (linked) {
    return linked
  }
  const own = args.tracker?.provider === 'plane' && args.tracker.project === args.planeProjectId
  return own ? args.trackerRepoId : null
}
