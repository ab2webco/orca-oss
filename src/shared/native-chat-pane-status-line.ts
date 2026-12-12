import type {
  ClaudeStatusLineRateLimits,
  ClaudeStatusLineWindow
} from './claude-statusline-rate-limits'

export const NATIVE_CHAT_PANE_STATUS_LINE_CHANNEL = 'nativeChat:paneStatusLine'

/** What one pane's running Claude last reported, as the chat footer shows it (ORCA-1687). */
export type NativeChatPaneStatusLine = {
  paneKey: string
  /** Managed account the process runs from; null for the shared home. */
  accountId: string | null
  contextPercent: number | null
  fiveHourPercent: number | null
  sevenDayPercent: number | null
  /** Model label the CLI reported (`model.display_name`); optional so older hosts' lines still parse. */
  model?: string | null
  /** Effort level the CLI reported (`effort.level`); optional so older hosts' lines still parse. */
  effort?: string | null
  /** Fast mode as the CLI reported it (`fast_mode`); null when the line did not say. */
  fastMode?: boolean | null
  updatedAt: number
}

function windowPercent(window: ClaudeStatusLineWindow | null | undefined): number | null {
  return window?.used_percentage ?? window?.utilization ?? null
}

export function nativeChatPaneStatusLineOf(
  event: Pick<
    ClaudeStatusLineRateLimits,
    'paneKey' | 'contextPercent' | 'fiveHour' | 'sevenDay' | 'model' | 'effort' | 'fastMode'
  >,
  accountId: string | null,
  now: number
): NativeChatPaneStatusLine | null {
  if (!event.paneKey) {
    return null
  }
  return {
    paneKey: event.paneKey,
    accountId,
    contextPercent: event.contextPercent ?? null,
    fiveHourPercent: windowPercent(event.fiveHour),
    sevenDayPercent: windowPercent(event.sevenDay),
    model: event.model ?? null,
    effort: event.effort ?? null,
    fastMode: event.fastMode ?? null,
    updatedAt: now
  }
}
