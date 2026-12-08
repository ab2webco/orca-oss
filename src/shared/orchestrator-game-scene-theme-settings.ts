import type { OrchestratorGameLayer } from './orchestrator-game-config'
import type { GlobalSettings } from './types'

/** The project's theme choice after `orca game scene theme`: what this machine stores and what applies. */
export type OrchestratorGameSceneThemeWrite = {
  /** This machine's choice for the repo; null when it stores none. */
  stored: string | null
  /** The choice that applies, from this machine or orca.yaml; null rotates by day. */
  applied: string | null
}

type GameProjects = GlobalSettings['orchestratorGameProjects']

/** The repo's layers with `theme` stored on this machine, or cleared when null. */
export function withOrchestratorGameProjectSceneTheme(
  projects: GameProjects,
  repoId: string,
  theme: string | null
): Record<string, OrchestratorGameLayer> {
  const next = { ...projects }
  const layer: OrchestratorGameLayer = { ...next[repoId] }
  delete layer.sceneTheme
  if (theme !== null) {
    layer.sceneTheme = theme
  }
  if (Object.keys(layer).length === 0) {
    delete next[repoId]
  } else {
    next[repoId] = layer
  }
  return next
}
