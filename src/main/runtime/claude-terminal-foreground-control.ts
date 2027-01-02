import { isShellProcess } from '../../shared/agent-detection'
import { recognizeAgentProcess } from '../../shared/agent-process-recognition'
import type { ClaudeTerminalSwitchCapture } from '../claude-accounts/atomic-terminal-account-switch'
import type { OrcaRuntimeService } from './orca-runtime'

const STOP_AGENT_TIMEOUT_MS = 20_000
const STOP_AGENT_ATTEMPT_MS = 6_000
const STOP_AGENT_POLL_MS = 250
/**
 * A Claude TUI reads Ctrl+C in raw mode, so it never receives it as SIGINT: the
 * first press only arms "Press Ctrl-C again to exit" and that arming lapses in
 * about two seconds. One press per attempt, attempts seconds apart, therefore
 * re-arms forever and never quits (ORCA-167). Measured against Claude Code
 * v2.1.220: two presses this close quit an idle TUI and the pane's foreground
 * returns to the shell within roughly half a second.
 */
const STOP_AGENT_QUIT_PRESSES = 2
const STOP_AGENT_QUIT_PRESS_GAP_MS = 250
const SOURCE_FOREGROUND_TIMEOUT_MS = 15_000
/**
 * The switch is accepted before this runs, so the self-switching agent's tool
 * subprocess has already been told the outcome and is exiting. PTY inspection
 * cannot see that subprocess at all — Claude spawns tools off the PTY, so the
 * pane's foreground stays `claude` either way — which is exactly why this waits
 * out one bounded grace instead of polling for the child to disappear.
 */
const CALLER_EXIT_GRACE_MS = 1_000
/** Native Claude launched by its resolved path: the kernel names the process after the version file. */
const NATIVE_CLAUDE_BINARY = /^\d+\.\d+\.\d+$/

/**
 * Whether the pane's foreground is the Claude agent itself. Why the wrapper counts: a
 * lead runs under `orca claude-teams`, which stays in front of the Claude it starts, so
 * the pane never names `claude` and a self-switch waited out its deadline (ORCA-1838).
 */
export function isClaudeAgentForeground(foregroundProcess: string | null): boolean {
  const agent = recognizeAgentProcess(foregroundProcess)?.agent
  return (
    agent === 'claude' ||
    agent === 'claude-agent-teams' ||
    // Why the basename: Linux reports the foreground as argv[0], often a full path.
    NATIVE_CLAUDE_BINARY.test(foregroundProcess?.trim().split(/[\\/]/).pop() ?? '')
  )
}

/** The only runtime surface the stop needs, so a live PTY can stand in for it. */
export type ClaudeTerminalForegroundRuntime = Pick<
  OrcaRuntimeService,
  'inspectTerminalProcess' | 'sendTerminal'
>

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitForShellForeground(
  runtime: ClaudeTerminalForegroundRuntime,
  capture: ClaudeTerminalSwitchCapture,
  deadline: number
): Promise<boolean> {
  for (;;) {
    let inspection: Awaited<ReturnType<OrcaRuntimeService['inspectTerminalProcess']>>
    try {
      inspection = await runtime.inspectTerminalProcess(capture.terminal)
    } catch {
      return false
    }
    if (
      !inspection.unavailable &&
      !inspection.hasChildProcesses &&
      inspection.foregroundProcess &&
      isShellProcess(inspection.foregroundProcess)
    ) {
      return true
    }
    if (Date.now() >= deadline) {
      return false
    }
    await delay(STOP_AGENT_POLL_MS)
  }
}

/**
 * Waits until the agent itself owns the terminal again, before a self-switch
 * interrupts it. The Ctrl+C lands on the whole foreground process group, which
 * is where the invoking tool call lives, so firing it immediately would kill the
 * caller mid-report and could cancel only that tool instead of ending the turn.
 */
export async function awaitClaudeTerminalSourceForeground(
  runtime: ClaudeTerminalForegroundRuntime,
  capture: ClaudeTerminalSwitchCapture
): Promise<boolean> {
  await delay(CALLER_EXIT_GRACE_MS)
  const deadline = Date.now() + SOURCE_FOREGROUND_TIMEOUT_MS
  for (;;) {
    try {
      const inspection = await runtime.inspectTerminalProcess(capture.terminal)
      if (!inspection.unavailable && isClaudeAgentForeground(inspection.foregroundProcess)) {
        return true
      }
    } catch {
      // The pane died with the caller; there is no agent left to interrupt.
      return false
    }
    if (Date.now() >= deadline) {
      return false
    }
    await delay(STOP_AGENT_POLL_MS)
  }
}

/**
 * Types the quit chord as separate presses rather than one coalesced write, so
 * the TUI gets a render cycle between them and actually arms its exit prompt.
 */
async function pressQuitChord(
  runtime: ClaudeTerminalForegroundRuntime,
  capture: ClaudeTerminalSwitchCapture
): Promise<boolean> {
  for (let press = 0; press < STOP_AGENT_QUIT_PRESSES; press += 1) {
    if (press > 0) {
      await delay(STOP_AGENT_QUIT_PRESS_GAP_MS)
    }
    try {
      await runtime.sendTerminal(capture.terminal, { interrupt: true })
    } catch {
      return false
    }
  }
  return true
}

/** Quit the foreground agent and wait until the shell owns the terminal again. */
export async function stopClaudeTerminalForegroundAgent(
  runtime: ClaudeTerminalForegroundRuntime,
  capture: ClaudeTerminalSwitchCapture
): Promise<boolean> {
  const deadline = Date.now() + STOP_AGENT_TIMEOUT_MS
  // Why retry the whole chord: a TUI holding typed input spends the first press
  // clearing it, so that attempt only arms the exit and the next one lands it.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!(await pressQuitChord(runtime, capture))) {
      return false
    }
    if (
      await waitForShellForeground(
        runtime,
        capture,
        Math.min(deadline, Date.now() + STOP_AGENT_ATTEMPT_MS)
      )
    ) {
      return true
    }
    if (Date.now() >= deadline) {
      return false
    }
  }
  return false
}

/**
 * Types a switch report only while a Claude agent holds the pane. Why the check: a pane
 * back at its shell would run the line as a command (in fish its parentheses too).
 */
export async function reportToClaudeTerminalAgent(
  runtime: Pick<OrcaRuntimeService, 'inspectTerminalProcess' | 'sendTerminalAgentPrompt'>,
  capture: ClaudeTerminalSwitchCapture,
  message: string
): Promise<boolean> {
  try {
    const inspection = await runtime.inspectTerminalProcess(capture.terminal)
    if (inspection.unavailable || !isClaudeAgentForeground(inspection.foregroundProcess)) {
      return false
    }
    return (await runtime.sendTerminalAgentPrompt(capture.terminal, message)).accepted
  } catch {
    return false
  }
}
