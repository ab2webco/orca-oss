// Ours at upstream's path (ORCA-1728): the events upstream's verbatim Codex journal translator reads.

export type CodexStructuredSessionEvent =
  | {
      type: 'notification'
      sessionId: string
      threadId: string
      method: string
      params: unknown
      /** Original host receipt time. */
      observedAt?: number
      /** Latest dispatch sequence when this turn or item notification was first received. */
      dispatchSequenceAtReceipt?: number
    }
  | { type: 'server-request'; sessionId: string; threadId: string; method: string; params: unknown }
  | { type: 'provider-frame'; sessionId: string; threadId: string; kind: string; payload: unknown }
  | {
      type: 'prompt'
      sessionId: string
      threadId: string
      method: string
      params: unknown
      codexItemId: string
      promptKey: string
    }
  | {
      type: 'ended'
      sessionId: string
      reason: string
      observedAt?: number
      fence?: number
      acquisitionGeneration?: string
    }
