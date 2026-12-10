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
}

const KINDS: readonly string[] = ['not-started', 'exited', 'missing']

const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null

/** Null for anything an older or newer host sent that this client cannot word. */
export function gameLeadResumeFailureOf(value: unknown): GameLeadResumeFailure | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const { kind, account, said } = value as Record<string, unknown>
  if (typeof kind !== 'string' || !KINDS.includes(kind)) {
    return null
  }
  return {
    kind: kind as GameLeadResumeFailure['kind'],
    account: textOrNull(account),
    said: textOrNull(said)
  }
}
