import type { OrcaRuntimeService } from '../../orca-runtime'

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
): Promise<void> {
  if (failedStage !== 'agent_readiness') {
    return
  }
  const agent = effects.find(
    (effect) =>
      effect.kind === 'terminal' &&
      effect.role === 'agent' &&
      effect.id &&
      STARTED_HERE.has(effect.action ?? '')
  )
  if (!agent?.id) {
    return
  }
  // Best-effort: the failed receipt goes back either way, and a close that fails leaves the terminal retained.
  await runtime.closeTerminal(agent.id).catch(() => undefined)
}
