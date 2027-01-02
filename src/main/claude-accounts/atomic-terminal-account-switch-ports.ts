import type { SleepingAgentLaunchConfig } from '../../shared/agent-session-resume'
import type { AgentStartupShell } from '../../shared/tui-agent-startup-shell'
import type {
  ClaudeTerminalAccountSwitchFailureReason,
  ClaudeTerminalAccountSwitchRequest,
  ClaudeTerminalAccountSwitchState
} from '../../shared/claude-terminal-account-switch'

/**
 * Immutable snapshot taken before anything is mutated. Every later step —
 * including rollback — reads argv, session id and ownership from here, never
 * from live process inspection or current settings defaults.
 */
export type ClaudeTerminalSwitchCapture = {
  operationId: string
  terminal: string
  ptyId: string
  paneKey: string | null
  sourceAccountId: string
  targetAccountId: string
  runtime: 'host' | 'wsl'
  wslDistro: string | null
  /** Worktree/folder cwd the transcript is filed under. */
  cwd: string
  /** Exact Claude provider session id that must come back after the relaunch. */
  sessionId: string
  launchConfig: SleepingAgentLaunchConfig
  platform: NodeJS.Platform
  /** Best known shell family before the source stops; `begin` supersedes it with proof. */
  shell: AgentStartupShell
  capturedAt: number
}

export type ClaudeTerminalSwitchCaptureOutcome =
  | { ok: true; capture: ClaudeTerminalSwitchCapture }
  | { ok: false; reason: ClaudeTerminalAccountSwitchFailureReason; message?: string }

export type ClaudeTerminalSwitchBeginOutcome =
  | { ok: true; configDir: string; reservationId: string; shell: AgentStartupShell }
  | {
      ok: false
      reason: ClaudeTerminalAccountSwitchFailureReason
      blockingTerminal?: string
    }

export type ClaudeTerminalSwitchSessionOutcome =
  | { ok: true }
  | {
      ok: false
      reason: 'foreground-timeout' | 'session-mismatch'
      observedSessionId?: string
    }

/**
 * I/O primitives. The state machine owns ordering and compensation; each port is
 * one effect, so the transaction is testable without a PTY, a vault or a hook.
 */
export type AtomicClaudeTerminalAccountSwitchPorts = {
  now(): number
  /** Reads runtime/PTY state; must not mutate bindings, reservations or the terminal. */
  capture(request: ClaudeTerminalAccountSwitchRequest): Promise<ClaudeTerminalSwitchCaptureOutcome>
  /**
   * Proves the target vault exists and is authenticated without the legacy
   * machine keychain. `label` is the proven account name the continuation
   * prompt uses, so no adapter has to pass one in.
   */
  validateTarget(
    capture: ClaudeTerminalSwitchCapture
  ): Promise<
    { ok: true; label?: string } | { ok: false; reason: ClaudeTerminalAccountSwitchFailureReason }
  >
  /** A linked shared transcript store is success with zero copies. */
  prepareTranscript(
    capture: ClaudeTerminalSwitchCapture
  ): Promise<
    { ok: true; copiedFileCount: number } | { ok: false; reason: 'transcript-unavailable' }
  >
  /**
   * True when a Claude launched against `configDir` (null = the source universe)
   * would report its session id on resume. Without it `awaitExactSession` can
   * only time out, so the switch must refuse rather than stop the agent.
   */
  verifyResumeObservability(args: {
    capture: ClaudeTerminalSwitchCapture
    configDir: string | null
  }): Promise<boolean>
  /**
   * Accepts Claude's folder trust for the pane's cwd in `configDir`'s config.
   * False means a launch there would stop on the trust dialog, which fires no
   * SessionStart hook, so verification could only time out (ORCA-1347).
   */
  trustTargetFolder(args: {
    capture: ClaudeTerminalSwitchCapture
    configDir: string
  }): Promise<boolean>
  /**
   * Self-switch only: waits until the agent — not the tool subprocess it spawned
   * to ask for the switch — owns the terminal's foreground again.
   */
  awaitSourceForeground(capture: ClaudeTerminalSwitchCapture): Promise<boolean>
  /** Ctrl+C the source Claude and wait for the shell to own the foreground again. */
  stopSource(capture: ClaudeTerminalSwitchCapture): Promise<boolean>
  /** Serializes this PTY, reserves the target account and releases the source binding. */
  begin(capture: ClaudeTerminalSwitchCapture): Promise<ClaudeTerminalSwitchBeginOutcome>
  writeLaunchCommand(args: {
    capture: ClaudeTerminalSwitchCapture
    command: string
  }): Promise<boolean>
  /** Fresh pane-scoped hook observation whose provider session id equals the captured one. */
  awaitExactSession(args: {
    capture: ClaudeTerminalSwitchCapture
    observedAfter: number
  }): Promise<ClaudeTerminalSwitchSessionOutcome>
  commit(args: { capture: ClaudeTerminalSwitchCapture; reservationId: string }): Promise<boolean>
  /**
   * Tears down a destination Claude that must not keep the pane. False means the pane's
   * foreground is unproven, so no launch line may be written into it.
   */
  stopDestination(capture: ClaudeTerminalSwitchCapture): Promise<boolean>
  abort(args: {
    capture: ClaudeTerminalSwitchCapture
    reservationId: string
  }): Promise<{ ok: true; configDir: string } | { ok: false }>
  deliverContinuation(args: {
    capture: ClaudeTerminalSwitchCapture
    prompt: string
  }): Promise<boolean>
  /**
   * Self-switch only: tells the agent holding the pane that its switch did not complete.
   * Its CLI exited at acceptance, so the pane is the only place left to hear it. Types
   * nothing, and returns false, unless a Claude agent holds the pane.
   */
  reportOutcome(args: { capture: ClaudeTerminalSwitchCapture; message: string }): Promise<boolean>
  onState?(event: {
    operationId: string
    state: ClaudeTerminalAccountSwitchState
    capture?: ClaudeTerminalSwitchCapture
  }): void
}
