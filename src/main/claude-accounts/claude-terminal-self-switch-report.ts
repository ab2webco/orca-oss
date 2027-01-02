import {
  describeClaudeTerminalAccountSwitchFailure,
  type ClaudeTerminalAccountSwitchResult,
  type ClaudeTerminalAccountSwitchState
} from '../../shared/claude-terminal-account-switch'

/**
 * Only where the source agent runs again: a refusal in `preflighting` already reached the
 * caller, and after `rollback-failed` the pane holds a bare shell that would run a prompt.
 */
const SOURCE_RUNNING_FAILURE_STATES: readonly ClaudeTerminalAccountSwitchState[] = [
  'stopping-source',
  'rolled-back'
]

/**
 * The line a self-switching agent reads when its switch did not happen, or null when
 * there is nothing to tell or no agent left to tell it. Its CLI exited at acceptance,
 * so this prompt is the only answer it gets (ORCA-1838).
 */
export function buildFailedSelfSwitchReport(args: {
  result: ClaudeTerminalAccountSwitchResult
  targetAccountId: string
  targetLabel: string | null
}): string | null {
  const { result, targetAccountId, targetLabel } = args
  if (!result.failure || !SOURCE_RUNNING_FAILURE_STATES.includes(result.state)) {
    return null
  }
  const target =
    targetLabel && targetLabel !== targetAccountId
      ? `${targetLabel} (${targetAccountId})`
      : targetAccountId
  return (
    `Account not switched to ${target}: ${describeClaudeTerminalAccountSwitchFailure(result.failure)} ` +
    `This session stays on its current account (operation ${result.operationId}, state ${result.state}).`
  )
}
