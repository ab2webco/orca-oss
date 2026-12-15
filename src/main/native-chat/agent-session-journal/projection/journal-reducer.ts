// Ours at upstream's path (ORCA-1728): the reducer fields upstream's verbatim queue events read;
// upstream's SQL journal reducer is not carried here.
export type JournalReducerState = {
  readonly sessionId: string
  readonly epoch: string
  readonly highestFence: number
}
