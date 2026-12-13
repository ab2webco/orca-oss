// ORCA-1718 stand-in: delegates to our runtime-terminal-inspection and maps its answer to upstream's shape.
import {
  confirmRuntimeTerminalForegroundProcess as confirmOurRuntimeTerminalForegroundProcess,
  inspectRuntimeTerminalProcess as inspectOurRuntimeTerminalProcess
} from '../../runtime-terminal-inspection'
import {
  clientOnlyUnverifiableInspection,
  isClientOnlyUnverifiableInspection,
  type TerminalProcessInspection as RuntimeTerminalProcessInspection,
  classifyTerminalProcessInspectionFailure
} from '../../../../../shared/terminal/pty/lifecycle/terminal-process-inspection'
import { useAppStore } from '../../../store'

// Why no old-host rule: none of our hosts send foregroundProcessEvidence, so it would void every remote read.
function normalizeInspectionResult(result: unknown): RuntimeTerminalProcessInspection {
  if (typeof result !== 'object' || result === null) {
    return clientOnlyUnverifiableInspection('terminal_gone')
  }
  if (isClientOnlyUnverifiableInspection(result)) {
    return clientOnlyUnverifiableInspection(
      typeof result.reason === 'string' ? result.reason : 'transport_loss'
    )
  }
  if ((result as { unavailable?: unknown }).unavailable === true) {
    return clientOnlyUnverifiableInspection('terminal_gone')
  }
  const { foregroundProcess, hasChildProcesses } = result as {
    foregroundProcess: string | null
    hasChildProcesses: boolean
  }
  return { foregroundProcess, hasChildProcesses }
}

/** Our inspect IPC and host RPC take no options, so upstream's scan options are not forwarded. */
export async function inspectRuntimeTerminalProcess(
  ptyId: string,
  _options?: {
    expectedIncarnationId?: string
    scanChildProcesses?: boolean
    steadyState?: boolean
    jobMembershipOnly?: boolean
    /** Local/daemon panes only: a fresh, terminal-scoped read of the PTY's foreground group. */
    foregroundOnly?: boolean
  }
): Promise<RuntimeTerminalProcessInspection> {
  try {
    return normalizeInspectionResult(
      await inspectOurRuntimeTerminalProcess(useAppStore.getState().settings, ptyId)
    )
  } catch (error) {
    const reason = classifyTerminalProcessInspectionFailure(error)
    if (reason) {
      return clientOnlyUnverifiableInspection(reason)
    }
    throw error
  }
}

export async function confirmRuntimeTerminalForegroundProcess(
  ptyId: string
): Promise<string | null> {
  return confirmOurRuntimeTerminalForegroundProcess(useAppStore.getState().settings, ptyId)
}
