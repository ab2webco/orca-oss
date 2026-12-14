// ORCA-1718 stand-in: delegates PTY input to our runtime-terminal-inspection send (local, SSH and runtime-host PTYs).
import type { TerminalInputKind } from '../../../../../shared/terminal/input/terminal-input-kind'
import { sendRuntimePtyInput as sendOurRuntimePtyInput } from '../../runtime-terminal-inspection'
import { useAppStore } from '../../../store'

// Our pty:write IPC carries no input kind, so `inputKind` only shapes upstream's atlas/telemetry paths we lack.
export function sendRuntimePtyInput(
  ptyId: string,
  data: string,
  _inputKind: TerminalInputKind
): boolean {
  return sendOurRuntimePtyInput(useAppStore.getState().settings, ptyId, data)
}
