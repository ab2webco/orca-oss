import type { NativeChatVisualTheme } from '../../shared/native-chat/visuals/native-chat-visual-theme'
import type {
  AgentType,
  NativeChatMessage,
  NativeChatTurnLifecycle
} from '../../shared/native-chat-types'
import type { NativeChatPaneStatusLine } from '../../shared/native-chat-pane-status-line'

// notFound marks a not-yet-on-disk miss (retry-worthy) vs a real read/parse error (#8401).
export type NativeChatReadSessionResult =
  | {
      messages: NativeChatMessage[]
      lifecycle?: NativeChatTurnLifecycle
    }
  | { error: string; notFound?: true }

/** Messages appended to a live-tailed transcript since the previous emit. */
export type NativeChatAppendedMessages = NativeChatMessage[]

export type NativeChatSubscriptionFrame =
  | {
      type: 'snapshot'
      messages: NativeChatMessage[]
      hasMore: boolean
      error?: string
      lifecycle?: NativeChatTurnLifecycle
    }
  | {
      type: 'replacement'
      messages: NativeChatMessage[]
      hasMore: boolean
      lifecycle?: NativeChatTurnLifecycle
    }
  | {
      type: 'appended'
      messages: NativeChatMessage[]
      lifecycle?: NativeChatTurnLifecycle
    }

/** Wire payload for the `nativeChat:appended` push channel. */
export type NativeChatAppendedPayload = {
  subscriptionId: string
  frame: NativeChatSubscriptionFrame
}

export type NativeChatSubscribeArgs = {
  /** Unique per-caller id, echoed on every append so multiple live panes in
   *  one renderer don't cross-talk. */
  subscriptionId: string
  agent: AgentType
  sessionId: string
  /** Authoritative transcript path from the agent hook (providerSession). */
  transcriptPath?: string
  /** First snapshot size; later readSession calls grow this for pagination. */
  limit?: number
}

export type NativeChatApi = {
  /** Upstream's theme for chat-created HTML file guests; this host opens no such guests, so it is absent. */
  publishVisualGuestTheme?: (theme: NativeChatVisualTheme) => void
  /** Upstream's paused-video frame capture; absent here, where no video note loads (no media URL). */
  captureFrame?: (rect: {
    x: number
    y: number
    width: number
    height: number
  }) => Promise<{ png: Uint8Array; width: number; height: number }>
  /** Read the on-disk transcript for an agent + session id, windowed to the most recent `limit`
   *  turns. `transcriptPath` is the hook-reported authoritative path, preferred over the id glob. */
  readSession: (
    agent: AgentType,
    sessionId: string,
    limit?: number,
    transcriptPath?: string,
    /** wakeWslDistro: this build stops no WSL distro when idle. beforeOffset: a row cursor this host does not stamp. */
    options?: { wakeWslDistro?: boolean; beforeOffset?: number }
  ) => Promise<NativeChatReadSessionResult>
  /** Live-tail a transcript. The first frame is a bounded race-safe snapshot;
   *  later frames contain only newly appended messages. */
  subscribe: (
    args: NativeChatSubscribeArgs,
    onFrame: (frame: NativeChatSubscriptionFrame) => void
  ) => () => void
  /** Each pane's newest status-line report, for the chat footer (ORCA-1687). */
  paneStatusLines: () => Promise<NativeChatPaneStatusLine[]>
  onPaneStatusLine: (callback: (line: NativeChatPaneStatusLine) => void) => () => void
}
