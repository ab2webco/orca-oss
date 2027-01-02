import type { AgentStartupShell } from '../../shared/tui-agent-startup-shell'
import { buildClaudeTerminalSwitchLaunchCommand } from './claude-terminal-switch-resume-command'
import type {
  ClaudeTerminalAccountSwitchFailure,
  ClaudeTerminalAccountSwitchFailureReason,
  ClaudeTerminalAccountSwitchRequest,
  ClaudeTerminalAccountSwitchResult,
  ClaudeTerminalAccountSwitchState
} from '../../shared/claude-terminal-account-switch'
import {
  buildClaudeAccountSwitchContinuationPrompt,
  claudeTerminalAccountSwitchFailureMessage
} from '../../shared/claude-terminal-account-switch'
import {
  buildFailedSelfSwitchReport,
  buildThrownSelfSwitchReport
} from './claude-terminal-self-switch-report'
import type {
  AtomicClaudeTerminalAccountSwitchPorts,
  ClaudeTerminalSwitchCapture
} from './atomic-terminal-account-switch-ports'

export type {
  AtomicClaudeTerminalAccountSwitchPorts,
  ClaudeTerminalSwitchBeginOutcome,
  ClaudeTerminalSwitchCapture,
  ClaudeTerminalSwitchCaptureOutcome,
  ClaudeTerminalSwitchSessionOutcome
} from './atomic-terminal-account-switch-ports'

function failure(
  reason: ClaudeTerminalAccountSwitchFailureReason,
  extra: Omit<ClaudeTerminalAccountSwitchFailure, 'reason' | 'message'> & { message?: string } = {}
): ClaudeTerminalAccountSwitchFailure {
  const { message, ...rest } = extra
  return {
    reason,
    message: message ?? claudeTerminalAccountSwitchFailureMessage(reason),
    ...rest
  }
}

/**
 * Runs the whole switch as one transaction on the runtime that owns the PTY.
 *
 * Ordering rules that the tests pin:
 * - Target auth, transcript reachability and a trusted launch configuration are
 *   proven BEFORE the source is stopped, so a refused switch never touches the
 *   terminal or any binding.
 * - The reservation cannot precede the stop: `begin` only accepts a proven-idle
 *   shell. The preflight above is what keeps that stop from being speculative.
 * - Only a fresh hook observation carrying the exact captured session id
 *   commits. "Claude is in the foreground" is not verification.
 * - Every failure after the stop runs the compensating rollback, and a rollback
 *   that cannot re-verify the source session reports `rollback-failed` with
 *   recovery context instead of any kind of success.
 */
export async function runAtomicClaudeTerminalAccountSwitch(
  request: ClaudeTerminalAccountSwitchRequest,
  ports: AtomicClaudeTerminalAccountSwitchPorts
): Promise<ClaudeTerminalAccountSwitchResult> {
  const seen: SwitchTransactionProgress = {
    capture: null,
    targetLabel: null,
    state: 'preflighting',
    destinationLive: false
  }
  const report = async (
    build: (capture: ClaudeTerminalSwitchCapture) => string | null
  ): Promise<void> => {
    const message = request.selfSwitch && seen.capture ? build(seen.capture) : null
    if (message && seen.capture) {
      await ports.reportOutcome({ capture: seen.capture, message }).catch(() => false)
    }
  }
  let result: ClaudeTerminalAccountSwitchResult
  try {
    result = await runSwitchTransaction(request, ports, seen)
  } catch (error) {
    await report((capture) =>
      buildThrownSelfSwitchReport({
        error,
        state: seen.state,
        operationId: capture.operationId,
        targetAccountId: capture.targetAccountId,
        targetLabel: seen.targetLabel
      })
    )
    throw error
  }
  await report((capture) =>
    buildFailedSelfSwitchReport({
      result,
      targetAccountId: capture.targetAccountId,
      targetLabel: seen.targetLabel,
      destinationLive: seen.destinationLive
    })
  )
  return result
}

/** What the transaction learned before it ended, for the report its caller can no longer read. */
type SwitchTransactionProgress = {
  capture: ClaudeTerminalSwitchCapture | null
  targetLabel: string | null
  state: ClaudeTerminalAccountSwitchState
  /** A rollback could not quit the destination, so Claude on the target account holds the pane. */
  destinationLive: boolean
}

async function runSwitchTransaction(
  request: ClaudeTerminalAccountSwitchRequest,
  ports: AtomicClaudeTerminalAccountSwitchPorts,
  seen: SwitchTransactionProgress
): Promise<ClaudeTerminalAccountSwitchResult> {
  let state: ClaudeTerminalAccountSwitchState = 'preflighting'
  let capture: ClaudeTerminalSwitchCapture | null = null
  const transition = (next: ClaudeTerminalAccountSwitchState): void => {
    state = next
    seen.state = next
    ports.onState?.({
      operationId: capture?.operationId ?? '',
      state: next,
      ...(capture ? { capture } : {})
    })
  }

  const captured = await ports.capture(request)
  if (!captured.ok) {
    return {
      operationId: '',
      state,
      terminal: request.target.kind === 'handle' ? request.target.terminal : '',
      ptyId: request.target.kind === 'pty' ? request.target.ptyId : '',
      sourceAccountId: null,
      targetAccountId: request.targetAccountId,
      sessionId: null,
      failure: failure(captured.reason, captured.message ? { message: captured.message } : {})
    }
  }
  capture = captured.capture
  seen.capture = capture

  const base = (
    nextState: ClaudeTerminalAccountSwitchState,
    extra: Partial<ClaudeTerminalAccountSwitchResult> = {}
  ): ClaudeTerminalAccountSwitchResult => ({
    operationId: capture!.operationId,
    state: nextState,
    terminal: capture!.terminal,
    ptyId: capture!.ptyId,
    sourceAccountId: capture!.sourceAccountId,
    targetAccountId: capture!.targetAccountId,
    sessionId: capture!.sessionId,
    ...extra
  })
  const refuse = (
    reason: ClaudeTerminalAccountSwitchFailureReason
  ): ClaudeTerminalAccountSwitchResult => base(state, { failure: failure(reason) })

  if (capture.sourceAccountId === capture.targetAccountId) {
    return refuse('target-already-active')
  }
  const target = await ports.validateTarget(capture)
  if (!target.ok) {
    return refuse(target.reason)
  }
  const targetLabel = target.label?.trim() || capture.targetAccountId
  seen.targetLabel = targetLabel
  // Why here: refusing an untrusted launch configuration must happen before the
  // Ctrl+C, not after — otherwise the agent is dead and argv has to be guessed.
  if (!capture.launchConfig.agentCommand?.trim()) {
    return refuse('missing-launch-config')
  }
  const transcript = await ports.prepareTranscript(capture)
  if (!transcript.ok) {
    return refuse(transcript.reason)
  }
  // Why before the stop: the rollback re-verifies the source the same way, so a
  // universe that cannot report a resume makes BOTH directions unverifiable —
  // refusing here is the difference between an untouched terminal and a
  // 90-second timeout that ends in a false rollback-failed.
  if (!(await ports.verifyResumeObservability({ capture, configDir: null }))) {
    return refuse('resume-verification-unavailable')
  }

  /**
   * Puts the captured source session back in the same PTY and re-verifies it.
   * `configDir` is null only when the shell still exports the source universe
   * (a failure before `begin` swapped it).
   */
  const restoreSource = async (args: {
    configDir: string | null
    shell: AgentStartupShell
  }): Promise<boolean> => {
    const command = buildClaudeTerminalSwitchLaunchCommand({
      sessionId: capture!.sessionId,
      launchConfig: capture!.launchConfig,
      shell: args.shell,
      platform: capture!.platform,
      configDir: args.configDir
    })
    if (!command.ok) {
      return false
    }
    const observedAfter = ports.now()
    if (!(await ports.writeLaunchCommand({ capture: capture!, command: command.command }))) {
      return false
    }
    const restored = await ports.awaitExactSession({ capture: capture!, observedAfter })
    return restored.ok
  }

  const rollbackFailed = (
    cause: ClaudeTerminalAccountSwitchFailure,
    configDir?: string
  ): ClaudeTerminalAccountSwitchResult => {
    transition('rollback-failed')
    return base('rollback-failed', {
      failure: cause,
      recovery: {
        accountId: capture!.sourceAccountId,
        sessionId: capture!.sessionId,
        terminal: capture!.terminal,
        ptyId: capture!.ptyId,
        ...(configDir ? { configDir } : {})
      }
    })
  }

  transition('stopping-source')
  // Why before the interrupt: on a self-switch the caller is a tool subprocess in
  // the agent's own foreground group, so a Ctrl+C now would kill the very tool
  // call that is reporting the operation — and might only cancel that tool
  // instead of ending the turn. The state change above is what releases the
  // accepted response, so the caller can exit while this waits.
  if (request.selfSwitch && !(await ports.awaitSourceForeground(capture))) {
    return base('stopping-source', { failure: failure('source-busy') })
  }
  if (!(await ports.stopSource(capture))) {
    // Nothing was released or reserved yet, so the source agent still owns the PTY.
    return base('stopping-source', { failure: failure('source-stop-failed') })
  }

  const begun = await ports.begin(capture)
  if (!begun.ok) {
    transition('rolling-back')
    // The source binding survives a failed `begin`, so only its CLI must come
    // back — and the PTY still exports the source universe.
    const restored = await restoreSource({ configDir: null, shell: capture.shell })
    const cause = failure(
      begun.reason,
      begun.blockingTerminal ? { blockingTerminal: begun.blockingTerminal } : {}
    )
    if (!restored) {
      return rollbackFailed(cause)
    }
    transition('rolled-back')
    return base('rolled-back', { failure: cause })
  }

  /**
   * Compensating transaction for every failure past `begin`. `launched` is false
   * before the target's launch line is written: there is no destination agent to
   * interrupt, and sending the chord anyway would hit the idle shell.
   */
  const rollback = async (
    cause: ClaudeTerminalAccountSwitchFailure,
    options: { launched?: boolean } = {}
  ): Promise<ClaudeTerminalAccountSwitchResult> => {
    transition('rolling-back')
    // Why the result matters: writing the source's launch line into a foreground still
    // owned by the destination agent types it at a TUI instead of a shell, which is how a
    // rollback ends up on a fresh session with no transcript (ORCA-169).
    const destinationStopped =
      options.launched === false ? true : await ports.stopDestination(capture!)
    // Why refusing beats relaunching: leaving the captured session unresumed is recoverable
    // from the recovery payload; losing its binding to a fresh session is not. The live
    // destination stays claimed on the target, or Orca could rotate that chain under it.
    if (!destinationStopped) {
      seen.destinationLive = true
      await ports.commit({ capture: capture!, reservationId: begun.reservationId })
      return rollbackFailed(cause)
    }
    const aborted = await ports.abort({ capture: capture!, reservationId: begun.reservationId })
    if (!aborted.ok) {
      return rollbackFailed(cause)
    }
    if (!(await restoreSource({ configDir: aborted.configDir, shell: begun.shell }))) {
      return rollbackFailed(cause, aborted.configDir)
    }
    transition('rolled-back')
    return base('rolled-back', { failure: cause })
  }

  // Why here and not only in preflight: `begin` is what prepares the target
  // vault, so this is the first moment its instrumentation is knowable — and the
  // last one before the destination Claude exists.
  if (!(await ports.verifyResumeObservability({ capture, configDir: begun.configDir }))) {
    return rollback(failure('resume-verification-unavailable'), { launched: false })
  }
  // Why: the spawn path seeds trust only in the vault it launched with; a target
  // vault that never ran in this folder would hold the resume on the trust dialog.
  if (!(await ports.trustTargetFolder({ capture, configDir: begun.configDir }))) {
    return rollback(failure('target-folder-untrusted'), { launched: false })
  }

  transition('launching-target')
  const launch = buildClaudeTerminalSwitchLaunchCommand({
    sessionId: capture.sessionId,
    launchConfig: capture.launchConfig,
    shell: begun.shell,
    platform: capture.platform,
    configDir: begun.configDir
  })
  if (!launch.ok) {
    return rollback(failure(launch.reason), { launched: false })
  }
  const observedAfter = ports.now()
  if (!(await ports.writeLaunchCommand({ capture, command: launch.command }))) {
    return rollback(failure('launch-write-failed'))
  }

  transition('verifying')
  const verified = await ports.awaitExactSession({ capture, observedAfter })
  if (!verified.ok) {
    return rollback(
      failure(
        verified.reason,
        verified.observedSessionId ? { observedSessionId: verified.observedSessionId } : {}
      )
    )
  }

  if (!(await ports.commit({ capture, reservationId: begun.reservationId }))) {
    return rollback(failure('commit-failed'))
  }

  transition('committed')
  // Why unconditional: every switch truncates whatever turn the stopped agent
  // was on, so the resumed session always needs exactly one nudge — and the
  // wording belongs here, not in whichever adapter asked for the switch.
  const continuationDelivered = await ports.deliverContinuation({
    capture,
    prompt: buildClaudeAccountSwitchContinuationPrompt(targetLabel)
  })
  return base('committed', {
    transcriptCopiedFileCount: transcript.copiedFileCount,
    continuationDelivered
  })
}
