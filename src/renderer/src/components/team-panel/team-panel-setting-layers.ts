import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { useAppStore } from '@/store'
import { checkRuntimeHooks } from '@/runtime/runtime-hooks-client'
import { getRepoExecutionHostId, type ExecutionHostId } from '../../../../shared/execution-host'
import type { OrchestratorGameLayer } from '../../../../shared/orchestrator-game-config'
import { isFolderRepo } from '../../../../shared/repo-kind'

export type TeamPanelSettingLayers = {
  global: OrchestratorGameLayer | undefined
  project: OrchestratorGameLayer | undefined
  local: OrchestratorGameLayer | undefined
}

// Why a shared store: the look, the scene style and each member header ask one read of orca.yaml.
const useProjectLayers = create<{ byScope: Record<string, OrchestratorGameLayer | null> }>(() => ({
  byScope: {}
}))
// Why every shown open: a hand edit shows when a panel opens, even while a terminal's member header
// still holds the project; parts that mount together share the read already in flight.
const reading = new Set<string>()

/** Test seam: forget every orca.yaml layer read so far. */
export function resetTeamPanelProjectLayers(): void {
  reading.clear()
  useProjectLayers.setState({ byScope: {} })
}

function openProjectLayer(
  scope: string,
  repoId: string,
  hostId: ExecutionHostId,
  background: boolean
): void {
  // Why: a background reader (the sidebar's rows) reads once but never re-reads for a panel.
  if (reading.has(scope) || (background && scope in useProjectLayers.getState().byScope)) {
    return
  }
  readProjectLayer(scope, repoId, hostId)
}

function readProjectLayer(scope: string, repoId: string, hostId: ExecutionHostId): void {
  reading.add(scope)
  void checkRuntimeHooks(useAppStore.getState().settings, repoId, hostId)
    .then((result) => result.hooks?.orchestratorGame ?? null)
    // Why null on failure: an unreadable orca.yaml must not hide the global and machine layers.
    .catch(() => null)
    .then((layer) => {
      reading.delete(scope)
      useProjectLayers.setState((s) => ({ byScope: { ...s.byScope, [scope]: layer } }))
    })
}

/** The active project's panel settings: global Settings, its orca.yaml and this machine's override. */
export function useTeamPanelSettingLayers(
  options: { background?: boolean } = {}
): TeamPanelSettingLayers {
  const repoId = useAppStore((s) =>
    s.activeWorktreeId ? (s.getKnownWorktreeById(s.activeWorktreeId)?.repoId ?? null) : null
  )
  return useProjectSettingLayers(repoId, options).layers
}

/** One project's layers; `read` turns true once its orca.yaml answered, or when it has none to read. */
export function useProjectSettingLayers(
  repoId: string | null,
  options: { background?: boolean } = {}
): { layers: TeamPanelSettingLayers; read: boolean } {
  const background = options.background === true
  const repo = useAppStore((s) => (repoId ? s.repos.find((one) => one.id === repoId) : undefined))
  // Why the repo's host, not the active workspace's: orca.yaml lives where the project lives.
  const hostId = repo && !isFolderRepo(repo) ? getRepoExecutionHostId(repo) : null
  const global = useAppStore((s) => s.settings?.orchestratorGame)
  const local = useAppStore((s) =>
    repoId ? s.settings?.orchestratorGameProjects?.[repoId] : undefined
  )
  const scope = repoId && hostId ? `${hostId}|${repoId}` : null
  useEffect(() => {
    if (scope && repoId && hostId) {
      openProjectLayer(scope, repoId, hostId, background)
    }
  }, [background, hostId, repoId, scope])
  const project = useProjectLayers((s) => (scope ? (s.byScope[scope] ?? undefined) : undefined))
  const read = useProjectLayers((s) => scope === null || scope in s.byScope)
  const layers = useMemo(() => ({ global, project, local }), [global, project, local])
  return { layers, read }
}
