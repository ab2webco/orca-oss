import {
  isWindowlessClaudeStatusLine,
  type ClaudeStatusLineRateLimits
} from '../../shared/claude-statusline-rate-limits'

/**
 * Sends a status line to the chat, and to the usage paths (quotas, reset countdown, runtime pane
 * notes) only when it carries a usage window. Why: a line from before the first API reply names
 * just the model, and its missing windows must never read as usage (ORCA-1721).
 */
export function routeClaudeStatusLine(
  event: ClaudeStatusLineRateLimits,
  sinks: {
    chat: (event: ClaudeStatusLineRateLimits) => void
    usage: (event: ClaudeStatusLineRateLimits) => void
  }
): void {
  if (!isWindowlessClaudeStatusLine(event)) {
    sinks.usage(event)
  }
  sinks.chat(event)
}
