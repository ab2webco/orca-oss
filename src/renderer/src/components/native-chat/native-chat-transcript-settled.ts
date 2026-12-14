type ReadPhase = 'loading' | 'awaiting' | 'ready' | 'error'

/** Retained rows only show for the same source, so a re-resolve or failed re-read must not drop an open question card. */
export function nativeChatTranscriptSettled(readPhase: ReadPhase, messageCount: number): boolean {
  return readPhase === 'ready' || messageCount > 0
}
