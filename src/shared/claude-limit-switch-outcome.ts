/** What Orca did when a Claude pane's turn ended on its account's usage limit (ORCA-1683). */
export type ClaudeLimitSwitchOutcome =
  | {
      outcome: 'switched'
      paneKey: string
      terminal: string
      fromAccountId: string
      toAccountId: string
      toLabel: string
    }
  | {
      /** The pane stays stopped on the limit: a member's quota death. */
      outcome: 'stopped'
      paneKey: string
      terminal: string
      fromAccountId: string
      reason: string
    }
