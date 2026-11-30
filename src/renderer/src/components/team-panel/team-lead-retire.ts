import { translate } from '@/i18n/i18n'
import { callRuntimeRpc, type RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import { hasRuntimeRpcErrorCode } from '@/runtime/runtime-rpc-result'

const RETIRE_TIMEOUT_MS = 15_000

/** What `game.leadRetire` answered, as a client acts on it (ORCA-1479). */
export type TeamLeadRetire =
  | { kind: 'retired' }
  | { kind: 'refused'; reason: 'running' | 'restoring' | 'not_found' | 'ambiguous' }
  | { kind: 'unsupported' }
  | { kind: 'failed'; reason: string }

type CallRpc = (target: RuntimeClientTarget, method: string, params: unknown) => Promise<unknown>

const callRetire: CallRpc = (target, method, params) =>
  callRuntimeRpc<unknown>(target, method, params, { timeoutMs: RETIRE_TIMEOUT_MS })

const REFUSALS = ['running', 'restoring', 'not_found', 'ambiguous'] as const

/** Retires a lead by its handle (the card) or a worktree's kept lead (the + menu) on the host. */
export async function retireTeamLead(
  target: RuntimeClientTarget,
  key: { lead: string } | { worktreeId: string },
  call: CallRpc = callRetire
): Promise<TeamLeadRetire> {
  try {
    const result = (await call(target, 'game.leadRetire', key)) as {
      retired?: unknown
      reason?: unknown
    } | null
    if (result?.retired === true) {
      return { kind: 'retired' }
    }
    const reason = REFUSALS.find((one) => one === result?.reason)
    return reason ? { kind: 'refused', reason } : { kind: 'failed', reason: String(result?.reason) }
  } catch (error) {
    if (hasRuntimeRpcErrorCode(error, 'method_not_found')) {
      return { kind: 'unsupported' }
    }
    return { kind: 'failed', reason: error instanceof Error ? error.message : String(error) }
  }
}

/** The toast for a retire that did not happen; null once it did. */
export function teamLeadRetireFailureOf(answer: TeamLeadRetire): string | null {
  switch (answer.kind) {
    case 'retired':
      return null
    case 'unsupported':
      return translate('teamPanel.lead.retireUnsupported', 'This host cannot retire a lead')
    case 'failed':
      return translate('teamPanel.lead.retireFailed', 'Could not retire the lead: {{value}}', {
        value: answer.reason
      })
    case 'refused':
      switch (answer.reason) {
        case 'running':
          return translate('teamPanel.lead.retireRunning', 'The lead still runs, so it stays')
        case 'restoring':
          return translate(
            'teamPanel.lead.retireRestoring',
            'The lead is still being restored after the restart. Try again in a minute.'
          )
        case 'not_found':
        case 'ambiguous':
          return translate('teamPanel.lead.retireNotFound', 'Orca found no single lead to retire')
      }
  }
}
