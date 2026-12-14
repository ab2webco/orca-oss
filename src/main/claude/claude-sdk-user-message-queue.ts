import type { SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'

/** The SDK's streaming-input prompt: it stays open, yielding each pushed message, until `end`. */
export class ClaudeSdkUserMessageQueue {
  private readonly pending: SDKUserMessage[] = []
  private wake: (() => void) | null = null
  private ended = false

  push(message: SDKUserMessage): void {
    if (this.ended) {
      throw new Error('This Claude session has closed; it takes no more messages.')
    }
    this.pending.push(message)
    this.wake?.()
  }

  /** Ends the prompt, which closes the CLI's stdin once queued messages are written. */
  end(): void {
    this.ended = true
    this.wake?.()
  }

  async *messages(): AsyncGenerator<SDKUserMessage, void> {
    while (true) {
      const next = this.pending.shift()
      if (next) {
        yield next
        continue
      }
      if (this.ended) {
        return
      }
      await new Promise<void>((resolve) => {
        this.wake = resolve
      })
      this.wake = null
    }
  }
}
