import type { OrcaRuntimeService } from './orca-runtime'
import { FRESH_LEAD_PROMPT } from './orchestrator-game-lead-rotation'
import { retryUnacceptedDispatchSubmit } from './orchestration/dispatch-submit-retry'
import { awaitFederatedAgentReadiness } from './rpc/methods/orchestration-federation-agent-readiness'

// Why a minute: a cold Claude tab loads its plugins before its composer takes input.
const FRESH_LEAD_READY_BUDGET_MS = 60_000

/**
 * Submits `/orca-game:lead fresh` in the rotation's new tab once Claude's composer takes input
 * (ORCA-1580): keys typed while Claude starts land in its composer without their Enter (ORCA-1575).
 * Throws when the tab never reached an idle Claude; an unaccepted submit gets the dispatch Enter retry.
 */
export async function submitFreshLeadPrompt(
  runtime: OrcaRuntimeService,
  handle: string
): Promise<void> {
  const ready = await awaitFederatedAgentReadiness({
    runtime,
    terminalHandle: handle,
    budgetMs: FRESH_LEAD_READY_BUDGET_MS
  })
  if (!ready.wait.satisfied) {
    throw new Error(`the new lead tab ${handle} never reached an idle Claude`)
  }
  const sent = await runtime.sendTerminalAgentPromptObservingTurn(handle, FRESH_LEAD_PROMPT)
  const submit = sent.submit
  void sent.turnAcceptance
    .then(async (result) => {
      if (!result.accepted && submit) {
        await retryUnacceptedDispatchSubmit({
          probe: submit,
          isAwaitingFirstTurn: () => true,
          onTurnSeen: () => {}
        })
      }
    })
    .catch(() => {})
}
