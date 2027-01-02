/**
 * Why a reopened lead's conversation did not come back, typed so each client words it in its own
 * language (ORCA-1686). `resumeError` keeps the host's English sentence for older clients.
 * - `not-started`: Claude never showed up in the reopened pane before the wait ended.
 * - `exited`: Claude started and quit; `said` is its last words, null when the pane kept none.
 * - `missing`: no Claude account holds the conversation, so nothing was spawned.
 */
export type GameLeadResumeFailure = {
  kind: 'not-started' | 'exited' | 'missing'
  /** The account's email, else its id; null for the machine's own Claude login. */
  account: string | null
  said: string | null
  /** From a host with ORCA-1837: why the reopen ran on `account`. */
  accountWhy?: GameLeadReopenAccountWhy
  /** From a host with ORCA-1837: Claude's exit code, when its shell reported one. */
  exitCode?: number
}

/**
 * - `recorded`: the account the record names, the one it last ran on.
 * - `transcript`: the account whose store holds the conversation, as the record names none.
 * - `unrecorded`: the record names no account, so the reopen took what a new tab gets there.
 * - `removed`: the account the record names is no longer in Orca, so the same.
 */
export type GameLeadReopenAccountWhy = 'recorded' | 'transcript' | 'unrecorded' | 'removed'

const KINDS: readonly string[] = ['not-started', 'exited', 'missing']
const ACCOUNT_WHYS: readonly string[] = ['recorded', 'transcript', 'unrecorded', 'removed']

const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null

/** Null for anything an older or newer host sent that this client cannot word. */
export function gameLeadResumeFailureOf(value: unknown): GameLeadResumeFailure | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const { kind, account, said, accountWhy, exitCode } = value as Record<string, unknown>
  if (typeof kind !== 'string' || !KINDS.includes(kind)) {
    return null
  }
  return {
    kind: kind as GameLeadResumeFailure['kind'],
    account: textOrNull(account),
    said: textOrNull(said),
    ...(typeof accountWhy === 'string' && ACCOUNT_WHYS.includes(accountWhy)
      ? { accountWhy: accountWhy as GameLeadReopenAccountWhy }
      : {}),
    ...(typeof exitCode === 'number' && Number.isInteger(exitCode) ? { exitCode } : {})
  }
}
