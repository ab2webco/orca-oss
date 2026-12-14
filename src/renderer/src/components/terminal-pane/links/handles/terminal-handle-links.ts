// ORCA-1718 stand-in: our terminal already focuses a pane by its terminal handle, so the chat uses it.
import { callRuntimeRpc } from '@/runtime/runtime-rpc-client'

export { focusRendererTerminalHandle } from '@/components/terminal-pane/terminal-handle-links'

export async function focusRuntimeTerminalHandle(
  handle: string,
  runtimeEnvironmentId: string | null
): Promise<void> {
  const environmentId = runtimeEnvironmentId?.trim()
  const target = environmentId
    ? ({ kind: 'environment', environmentId } as const)
    : ({ kind: 'local' } as const)
  // Main owns term_* mapping; resolve through terminal.focus on click instead of mirroring hover state.
  await callRuntimeRpc(target, 'terminal.focus', { terminal: handle, navigation: 'host' })
}
