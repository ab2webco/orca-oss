// ORCA-1718 stand-in: delegates verified PTY input to our runtime-terminal-inspection send.
import type { TerminalInputKind } from '../../../../../shared/terminal/input/terminal-input-kind'
import { isTerminalInputTooLargeWithDeferredMeasurement } from '../../../../../shared/terminal/input/terminal-input'
import {
  recordRuntimeTerminalInputForPtyId,
  sendRuntimePtyInputVerified as sendOurRuntimePtyInputVerified
} from '../../runtime-terminal-inspection'
import { getRemoteRuntimePtyOwner } from '../identity/remote-runtime-pty-owner'
import { useAppStore } from '../../../store'

/**
 * True means accepted, false means refusal. `requireWriteSettlement` asks the local provider for its
 * acknowledgment; our hosts take no `requireStartupDialog`, so that option is not forwarded.
 */
export async function sendRuntimePtyInputVerified(
  ptyId: string,
  data: string,
  _inputKind: TerminalInputKind,
  options?: { requireWriteSettlement?: true; requireStartupDialog?: string }
): Promise<boolean> {
  if (options?.requireWriteSettlement && !getRemoteRuntimePtyOwner(ptyId)) {
    const tooLarge = isTerminalInputTooLargeWithDeferredMeasurement(data)
    if (typeof tooLarge === 'boolean' ? tooLarge : await tooLarge) {
      return false
    }
    // Why: an answer that dismisses its card must not fall back to an unacknowledged write.
    const accepted = await window.api.pty.writeAccepted(ptyId, data)
    if (accepted) {
      recordRuntimeTerminalInputForPtyId(ptyId)
    }
    return accepted
  }
  return sendOurRuntimePtyInputVerified(useAppStore.getState().settings, ptyId, data)
}
