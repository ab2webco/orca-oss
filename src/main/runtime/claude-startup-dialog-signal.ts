import type { RuntimeTerminalWaitBlockedReason } from '../../shared/runtime-types'
import { AGENT_STARTUP_BLOCKED_PREFIX } from '../../shared/orchestrator-game-host-start-block'

export type ClaudeStartupDialogReason = Extract<
  RuntimeTerminalWaitBlockedReason,
  'claude-folder-trust-prompt' | 'claude-bypass-permissions-prompt' | 'claude-first-run-setup'
>

// Why: Claude's closing redraw (`CSI 4A`) drops the option rows from the tail, so match the headings that survive it.
const CLAUDE_FOLDER_TRUST_HEADING = 'accessing workspace:'
const CLAUDE_BYPASS_PERMISSIONS_HEADING = 'running in bypass permissions mode'
// Why: a config that never finished onboarding stops on this theme picker before any login.
const CLAUDE_FIRST_RUN_MARKER = 'choose the text style'
const CLAUDE_FIRST_RUN_BANNER = 'welcome to claude code'
const CLAUDE_DIALOG_TAIL_MARKERS = [
  'no, exit',
  'yes, i trust this folder',
  'yes, i accept',
  'enter to confirm'
]

/** Claude startup dialogs in a lowercased wait text, for the shared blocked-signal scan. */
export function findClaudeStartupDialogSignals(
  normalized: string
): { reason: ClaudeStartupDialogReason; index: number }[] {
  const signals: { reason: ClaudeStartupDialogReason; index: number }[] = []
  const firstRun = findClaudeFirstRunSignal(normalized)
  if (firstRun) {
    signals.push(firstRun)
  }
  // Why: the dialogs precede the banner; text after it is the session itself, e.g. a member reading this file.
  if (findClaudeBannerIndex(normalized) !== null) {
    return signals
  }
  const trustIndex = normalized.lastIndexOf(CLAUDE_FOLDER_TRUST_HEADING)
  const bypassIndex = normalized.lastIndexOf(CLAUDE_BYPASS_PERMISSIONS_HEADING)
  if (trustIndex !== -1 && normalized.includes('trust', trustIndex)) {
    signals.push({
      reason: 'claude-folder-trust-prompt',
      index: dialogEndIndex(normalized, trustIndex, bypassIndex)
    })
  }
  if (bypassIndex !== -1) {
    signals.push({
      reason: 'claude-bypass-permissions-prompt',
      index: dialogEndIndex(normalized, bypassIndex, trustIndex)
    })
  }
  return signals
}

// Why: first-run screens draw under the welcome banner; a later session banner means onboarding was finished.
function findClaudeFirstRunSignal(
  normalized: string
): { reason: ClaudeStartupDialogReason; index: number } | null {
  const index = normalized.lastIndexOf(CLAUDE_FIRST_RUN_MARKER)
  if (index === -1) {
    return null
  }
  const welcomeIndex = normalized.lastIndexOf(CLAUDE_FIRST_RUN_BANNER)
  const bannerIndex = findClaudeBannerIndex(normalized)
  const latestBannerIsWelcome =
    bannerIndex === null ||
    (welcomeIndex !== -1 && bannerIndex <= welcomeIndex + CLAUDE_FIRST_RUN_BANNER.length)
  return latestBannerIsWelcome && (bannerIndex ?? -1) < index
    ? { reason: 'claude-first-run-setup', index }
    : null
}

// Why: the latest candidate wins, so anchor past the dialog's last row to outrank the generic "trust this" match inside it (ORCA-1798).
function dialogEndIndex(
  normalized: string,
  headingIndex: number,
  otherHeadingIndex: number
): number {
  const segment = normalized.slice(
    headingIndex,
    otherHeadingIndex > headingIndex ? otherHeadingIndex : undefined
  )
  return (
    headingIndex +
    Math.max(
      0,
      ...CLAUDE_DIALOG_TAIL_MARKERS.map((marker) => {
        const index = segment.lastIndexOf(marker)
        return index === -1 ? 0 : index + marker.length
      })
    )
  )
}

/** Claude's welcome banner prints only once its startup dialogs are answered. */
export function findClaudeBannerIndex(normalized: string): number | null {
  const index = Math.max(
    normalized.lastIndexOf('claude code v'),
    normalized.lastIndexOf('welcome to claude code')
  )
  return index === -1 ? null : index
}

const CLAUDE_STARTUP_DIALOG_NEXT_STEPS: Record<ClaudeStartupDialogReason, string> = {
  'claude-folder-trust-prompt':
    'Claude Code is asking whether to trust this folder. Run claude once in that folder on this host, accept the trust prompt, then launch again',
  'claude-bypass-permissions-prompt':
    "Claude Code is asking to accept Bypass Permissions mode for this account's config. Run claude --dangerously-skip-permissions once on this host with that account, choose 'Yes, I accept', then launch again",
  'claude-first-run-setup':
    "Claude Code on this host has never been set up or signed in for the config this launch used (often the host's global ~/.claude login). Launch on one of this host's managed accounts (--account, or the project's accounts: auto), or run claude once on this host with that config, finish its setup and sign in, then launch again"
}

const CODEX_STARTUP_DIALOG_NEXT_STEPS: Partial<Record<RuntimeTerminalWaitBlockedReason, string>> = {
  'codex-hooks-review-prompt':
    "Codex is asking to review hooks in this account's CODEX_HOME that are new or changed, and Orca never trusts them for you. The person answers it from the member's chat card or terminal; to go on without them, send `orca terminal send --terminal <member handle> --text 3 --enter` (Continue without trusting). Trusting them is the person's call"
}

/** The refusal a launch reports when the agent stopped on a startup prompt; Claude's and Codex's hooks dialogs carry their next step. */
export function describeAgentStartupBlocked(reason: RuntimeTerminalWaitBlockedReason): string {
  const nextStep =
    (CLAUDE_STARTUP_DIALOG_NEXT_STEPS as Partial<Record<string, string>>)[reason] ??
    CODEX_STARTUP_DIALOG_NEXT_STEPS[reason]
  return nextStep
    ? `${AGENT_STARTUP_BLOCKED_PREFIX}: ${reason}. ${nextStep}.`
    : `${AGENT_STARTUP_BLOCKED_PREFIX}: ${reason}`
}
