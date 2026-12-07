import type { OrchestratorGameLead, OrchestratorGameLeadState } from './orchestrator-game-lead'

/**
 * `orchestratorGame.secondReview`: autoReview also starts a second-provider (or blind same-provider)
 * reviewer on a risky PR. Top level, not in mergePolicy: an older Orca only warns about it here.
 */
export function parseGameSecondReview(raw: unknown): {
  value: boolean | undefined
  warnings: string[]
} {
  return typeof raw === 'boolean'
    ? { value: raw, warnings: [] }
    : { value: undefined, warnings: ['orchestratorGame.secondReview must be true or false'] }
}

/** The lead with secondReview when the last layer that sets it turns it on; absent is off. */
export function withGameSecondReview(
  lead: OrchestratorGameLead,
  layers: readonly ({ secondReview?: boolean } | undefined)[]
): OrchestratorGameLeadState {
  const on = layers.reduce<boolean>((current, layer) => layer?.secondReview ?? current, false)
  return on ? { ...lead, secondReview: true } : lead
}
