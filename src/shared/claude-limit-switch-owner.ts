/**
 * Whether the runtime that owns a local Claude pane, not the window showing it,
 * moves that pane off a spent account at turn end (ORCA-1683). The two must never
 * both act on one pane, so both sides ask this one question.
 *
 * Why the window keeps the rest: a pane on the machine-wide login has no account
 * the runtime can release, and a custom-endpoint source or a configured last-resort
 * failover opens a new tab, which only a window can do.
 */
export function isRuntimeDrivenClaudeLimitSwitch(args: {
  injectedAccountId: string | null
  sourceIsCustomEndpoint: boolean
  failoverAccountConfigured: boolean
}): boolean {
  return (
    args.injectedAccountId !== null &&
    !args.sourceIsCustomEndpoint &&
    !args.failoverAccountConfigured
  )
}
