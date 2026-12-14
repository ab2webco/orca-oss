import { describe, expect, it } from 'vitest'
import { nativeChatTranscriptSettled } from './native-chat-transcript-settled'

describe('nativeChatTranscriptSettled', () => {
  it('is settled once the read is ready', () => {
    expect(nativeChatTranscriptSettled('ready', 0)).toBe(true)
  })

  it('stays settled while a read that failed or re-resolved still shows the retained transcript', () => {
    for (const phase of ['error', 'awaiting', 'loading'] as const) {
      expect(nativeChatTranscriptSettled(phase, 3)).toBe(true)
    }
  })

  it('is unsettled while nothing has loaded yet', () => {
    for (const phase of ['error', 'awaiting', 'loading'] as const) {
      expect(nativeChatTranscriptSettled(phase, 0)).toBe(false)
    }
  })
})
