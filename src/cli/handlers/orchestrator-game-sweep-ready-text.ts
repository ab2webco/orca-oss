import type { GameSweepReadyEntry } from '../../shared/orchestrator-game-sweep'

const HEADS = { ready: 'ready', owner: 'waits for the person', blocked: 'blocked' } as const

/** `game sweep`'s merge lines, one per member PR the readiness rule names (ORCA-1517). */
export function formatSweepReady(entries: readonly GameSweepReadyEntry[] | undefined): string[] {
  return (entries ?? []).map(
    ({ row, ready }) =>
      `${row.ticket ?? row.name} ${HEADS[ready.verdict]}${ready.blockedBy ? `: ${ready.blockedBy} open` : ''}\n  why: ${ready.why}`
  )
}
