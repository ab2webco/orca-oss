import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import { mergeWorktreeIdentity } from './worktree-identity-merge'

const WORKTREE_KEY_PREFIX = 'worktree:'

function movedWorktreeId(id: string | null, fromPrefix: string, toId: string): string | null {
  if (id?.startsWith(fromPrefix)) {
    return `${toId}::${id.slice(fromPrefix.length)}`
  }
  if (id?.startsWith(`${WORKTREE_KEY_PREFIX}${fromPrefix}`)) {
    return `${WORKTREE_KEY_PREFIX}${toId}::${id.slice(WORKTREE_KEY_PREFIX.length + fromPrefix.length)}`
  }
  return id
}

function moveAutomations(state: StoreOwnedPersistedState, fromId: string, toId: string): void {
  if (!state.automations) {
    return
  }
  const fromPrefix = `${fromId}::`
  state.automations = state.automations.map((automation) => {
    const context = automation.runContext
    if (
      automation.projectId !== fromId &&
      context?.repoId !== fromId &&
      movedWorktreeId(automation.workspaceId, fromPrefix, toId) === automation.workspaceId
    ) {
      return automation
    }
    return {
      ...automation,
      projectId: automation.projectId === fromId ? toId : automation.projectId,
      workspaceId: movedWorktreeId(automation.workspaceId, fromPrefix, toId),
      ...(context?.repoId === fromId
        ? {
            runContext: {
              ...context,
              repoId: toId,
              // Why: a setup derived from a repo carries the repo's id as its own.
              projectHostSetupId:
                context.projectHostSetupId === fromId ? toId : context.projectHostSetupId
            }
          }
        : {})
    }
  })
}

/** Moves every repo-id-keyed record from `fromId` to `toId`; the target's own entries win. */
export function moveRepoKeyedState(
  state: StoreOwnedPersistedState,
  fromId: string,
  toId: string
): void {
  const fromPrefix = `${fromId}::`
  const worktreeIds = new Set(Object.keys(state.worktreeMeta))
  for (const session of [
    state.workspaceSession,
    ...Object.values(state.workspaceSessionsByHostId ?? {})
  ]) {
    for (const key of [
      ...Object.keys(session?.tabsByWorktree ?? {}),
      ...Object.keys(session?.unifiedTabs ?? {})
    ]) {
      worktreeIds.add(
        key.startsWith(WORKTREE_KEY_PREFIX) ? key.slice(WORKTREE_KEY_PREFIX.length) : key
      )
    }
  }
  for (const worktreeId of worktreeIds) {
    if (!worktreeId.startsWith(fromPrefix)) {
      continue
    }
    mergeWorktreeIdentity(state, worktreeId, `${toId}::${worktreeId.slice(fromPrefix.length)}`)
  }
  for (const session of [
    state.workspaceSession,
    ...Object.values(state.workspaceSessionsByHostId ?? {})
  ]) {
    if (session?.activeRepoId === fromId) {
      session.activeRepoId = toId
    }
  }
  const projects = state.settings.orchestratorGameProjects
  if (projects?.[fromId]) {
    state.settings.orchestratorGameProjects = {
      ...projects,
      [toId]: { ...projects[fromId], ...projects[toId] }
    }
    delete state.settings.orchestratorGameProjects[fromId]
  }
  const presets = state.sparsePresetsByRepo[fromId]
  if (presets) {
    const kept = state.sparsePresetsByRepo[toId] ?? []
    const names = new Set(kept.map((preset) => preset.name))
    state.sparsePresetsByRepo[toId] = [
      ...kept,
      ...presets.filter((preset) => !names.has(preset.name))
    ]
    delete state.sparsePresetsByRepo[fromId]
  }
  const retired = state.retiredWorktreeNamesByRepo
  const moved = retired?.[fromId]
  if (retired && moved) {
    const kept = retired[toId]
    retired[toId] = kept
      ? {
          exhaustedTiers: Math.max(kept.exhaustedTiers, moved.exhaustedTiers),
          names: [...new Set([...kept.names, ...moved.names])]
        }
      : moved
    delete retired[fromId]
  }
  moveAutomations(state, fromId, toId)
}
