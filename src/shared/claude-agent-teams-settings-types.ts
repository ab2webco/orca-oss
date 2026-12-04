import type { ClaudeAgentTeamsMode } from './claude-agent-teams-tmux-compat'

export type ClaudeAgentTeamsSettings = {
  /** Experimental Claude Agent Teams; native panes use a tmux-compatible shim so teammate output stays on the normal PTY path. */
  claudeAgentTeamsMode?: ClaudeAgentTeamsMode
  /** One-shot guard: start Claude Agent Teams hidden for existing profiles without overriding later opt-ins. */
  claudeAgentTeamsDefaultDisabledMigrated?: boolean
  /** True while Agent Teams stays off only because that one-shot guard turned it off, so Settings can say why. */
  claudeAgentTeamsDisabledByImport?: boolean
}
