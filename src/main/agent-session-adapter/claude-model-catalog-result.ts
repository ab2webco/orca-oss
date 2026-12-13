import type { AgentSessionModelCatalogResult } from '../../shared/agent-session/agent-session-wire'
import {
  claudeFastModeSupport,
  wireClaudeModels
} from '../claude/structured/launch/claude-structured-catalog-listing'
import type { ListedModel } from '../claude/structured/launch/claude-structured-model-catalog'

/** Upstream's catalog answer for a Claude listing: wire rows, each with its Fast support, and the
 *  listing's overall Fast support, so the picker shows the Fast chip for the models that have it. */
export function claudeModelCatalogResult(
  origin: 'live-session' | 'probe',
  models: readonly ListedModel[],
  fetchedAt: number
): AgentSessionModelCatalogResult {
  const fastModeSupport = claudeFastModeSupport(models)
  return {
    origin,
    models: wireClaudeModels(models),
    fetchedAt,
    ...(fastModeSupport ? { fastModeSupport } : {})
  }
}
