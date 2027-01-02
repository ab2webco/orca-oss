import {
  describeClaudeTerminalAccountSwitchFailure,
  describeClaudeTerminalAccountSwitchRecovery,
  type ClaudeTerminalAccountSwitchResult,
  type ClaudeTerminalAccountSwitchState
} from '../../shared/claude-terminal-account-switch'

/** Where the source agent runs again: a refusal in `preflighting` already reached the caller. */
const SOURCE_RUNNING_FAILURE_STATES: readonly ClaudeTerminalAccountSwitchState[] = [
  'stopping-source',
  'rolled-back'
]
/** Before `begin` swaps the pane's account, so any agent still in it is the source. */
const SOURCE_UNTOUCHED_STATES: readonly ClaudeTerminalAccountSwitchState[] = [
  'preflighting',
  'stopping-source'
]

function targetName(targetAccountId: string, targetLabel: string | null): string {
  return targetLabel && targetLabel !== targetAccountId
    ? `${targetLabel} (${targetAccountId})`
    : targetAccountId
}

/**
 * The line a self-switching agent reads when its switch did not complete, or null when
 * there is nothing to tell. Its CLI exited at acceptance, so this prompt is the only
 * answer it gets (ORCA-1838). A pane left on a bare shell is never typed into: the port
 * checks that a Claude agent holds it.
 */
export function buildFailedSelfSwitchReport(args: {
  result: ClaudeTerminalAccountSwitchResult
  targetAccountId: string
  targetLabel: string | null
  destinationLive: boolean
}): string | null {
  const { result } = args
  if (!result.failure) {
    return null
  }
  const target = targetName(args.targetAccountId, args.targetLabel)
  const reason = describeClaudeTerminalAccountSwitchFailure(result.failure)
  if (SOURCE_RUNNING_FAILURE_STATES.includes(result.state)) {
    return (
      `Account not switched to ${target}: ${reason} ` +
      `This session stays on its current account (operation ${result.operationId}, state ${result.state}).`
    )
  }
  if (result.state !== 'rollback-failed') {
    return null
  }
  const recovery = result.recovery
    ? ` ${describeClaudeTerminalAccountSwitchRecovery(result.recovery)}.`
    : ''
  const tail = `(operation ${result.operationId}, state rollback-failed).${recovery}`
  if (!args.destinationLive) {
    // A restore line may have been written, so whatever holds the pane is unverified.
    return (
      `Account switch to ${target} did not complete and could not be rolled back: ${reason} ` +
      `Orca could not confirm which session or account this pane resumed ${tail}`
    )
  }
  // commit-failed comes after the destination resume was verified.
  const resume =
    result.failure.reason === 'commit-failed'
      ? 'it resumed this conversation there, but Orca could not bind the pane to that account'
      : 'Orca did not confirm it resumed this conversation'
  return (
    `Account switch to ${target} failed and could not be rolled back: ${reason} ` +
    `This pane now runs on ${target}, not on ${result.sourceAccountId ?? 'its previous account'}, and ${resume} ${tail}`
  )
}

/** The line for a switch whose transaction threw, so it has no result to describe. */
export function buildThrownSelfSwitchReport(args: {
  error: unknown
  state: ClaudeTerminalAccountSwitchState
  operationId: string
  targetAccountId: string
  targetLabel: string | null
}): string {
  const detail = args.error instanceof Error ? args.error.message : String(args.error)
  const where = SOURCE_UNTOUCHED_STATES.includes(args.state)
    ? 'This session stays on its current account'
    : 'Orca could not confirm which account this session runs on now'
  return (
    `Account switch to ${targetName(args.targetAccountId, args.targetLabel)} stopped on an error in state ${args.state}: ${detail}. ` +
    `${where} (operation ${args.operationId}).`
  )
}
