import type { OrcaRuntimeService } from '../../orca-runtime'

// setup_wait is the same blocked pane: the agent never became ready, then the setup it waited on failed.
const CLOSES_AGENT_AT = new Set(['agent_readiness', 'setup_wait'])
const STARTED_HERE = new Set(['created', 'reused_agent_terminal'])

/**
 * Closes the agent terminal a start opened when it failed before the agent was ready, so a prompt
 * answered later cannot run a brief whose dispatch already failed (ORCA-1798). A terminal the caller
 * passed in is theirs and stays.
 */
export async function closeFailedStartAgent(
  runtime: Pick<OrcaRuntimeService, 'closeTerminal'>,
  effects: readonly { kind: string; role?: string; id?: string; action?: string }[],
  failedStage: string
): Promise<string | null> {
  if (!CLOSES_AGENT_AT.has(failedStage)) {
    return null
  }
  const agent = effects.find(
    (effect) =>
      effect.kind === 'terminal' &&
      effect.role === 'agent' &&
      effect.id &&
      STARTED_HERE.has(effect.action ?? '')
  )
  if (!agent?.id) {
    return null
  }
  // Best-effort: the failed receipt goes back either way, and a close that fails leaves the terminal retained.
  const closed = await runtime.closeTerminal(agent.id).then(
    () => true,
    () => false
  )
  return closed ? agent.id : null
}

/** A closed pane stays in the receipt as history, but no longer as a pane that may come up under the member's name. */
export function markClosedAgentEffect(effects: unknown[], closedId: string | null): unknown[] {
  if (!closedId) {
    return effects
  }
  return effects.map((effect) =>
    (effect as { kind?: string; id?: string }).kind === 'terminal' &&
    (effect as { id?: string }).id === closedId
      ? { ...(effect as object), action: 'closed_after_failed_start' }
      : effect
  )
}
