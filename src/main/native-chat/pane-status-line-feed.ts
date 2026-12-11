import type { NativeChatPaneStatusLine } from '../../shared/native-chat-pane-status-line'

const MAX_PANES = 512

/** Each pane's newest status-line report, kept so a chat opened between posts still has one. */
export class NativeChatPaneStatusLineFeed {
  private readonly byPane = new Map<string, NativeChatPaneStatusLine>()

  constructor(private readonly maxPanes = MAX_PANES) {}

  record(line: NativeChatPaneStatusLine): void {
    this.byPane.delete(line.paneKey)
    this.byPane.set(line.paneKey, line)
    if (this.byPane.size > this.maxPanes) {
      const oldest = this.byPane.keys().next().value
      if (oldest !== undefined) {
        this.byPane.delete(oldest)
      }
    }
  }

  snapshot(): NativeChatPaneStatusLine[] {
    return [...this.byPane.values()]
  }
}

export const nativeChatPaneStatusLineFeed = new NativeChatPaneStatusLineFeed()
