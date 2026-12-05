import type { OrcaRuntimeService } from './orca-runtime'
import { retryUnacceptedDispatchSubmit } from './orchestration/dispatch-submit-retry'
import { awaitFederatedAgentReadiness } from './rpc/methods/orchestration-federation-agent-readiness'

// Why a minute: a cold Claude tab loads its plugins before its composer takes input.
const AGENT_STARTUP_PROMPT_READY_BUDGET_MS = 60_000

/**
 * Submits a prompt to a Claude that Orca just launched, once its composer takes input (ORCA-1580,
 * ORCA-1586): keys typed while Claude starts land in its composer without their Enter (ORCA-1575).
 * Throws when the tab never reached an idle Claude or the Enter retries ran out, so the caller can
 * report the lost prompt; resolves once Claude took the turn or nothing could prove it did not.
 */
export async function submitAgentStartupPrompt(
  runtime: OrcaRuntimeService,
  handle: string,
  prompt: string,
  deps: { sleep?: (ms: number) => Promise<void> } = {}
): Promise<void> {
  const ready = await awaitFederatedAgentReadiness({
    runtime,
    terminalHandle: handle,
    budgetMs: AGENT_STARTUP_PROMPT_READY_BUDGET_MS
  })
  if (!ready.wait.satisfied) {
    throw new Error(`the tab ${handle} never reached an idle Claude`)
  }
  const sent = await runtime.sendTerminalAgentPromptObservingTurn(handle, prompt)
  const acceptance = await sent.turnAcceptance
  if (acceptance.accepted || !sent.submit) {
    return
  }
  const retry = await retryUnacceptedDispatchSubmit({
    probe: sent.submit,
    isAwaitingFirstTurn: () => true,
    onTurnSeen: () => {},
    ...(deps.sleep ? { sleep: deps.sleep } : {})
  })
  if (retry.outcome === 'exhausted') {
    throw new Error(`Claude in ${handle} never started a turn after ${retry.presses} Enter retries`)
  }
}
