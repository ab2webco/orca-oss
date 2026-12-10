import { submitByteFormOf } from '../../../../shared/terminal-submit-byte'

type RendererSubmitSource = 'ime-native-text' | 'ime-composition' | 'shortcut'

/**
 * Names, for main's submit-write log, the source of a renderer write that carries
 * a submit byte (ORCA-1663); main otherwise counts it as a plain keystroke.
 * Sent just before the write on the same IPC pipe, so it labels that write.
 */
export function noteTerminalSubmitInputSource(
  ptyId: string | null | undefined,
  source: RendererSubmitSource,
  data: string
): void {
  if (!ptyId || submitByteFormOf(data) === null) {
    return
  }
  window.api?.pty?.noteInputSource?.(ptyId, source)
}
