// ORCA-1718 stand-in: delegates to our runtime-terminal-stream subscription (runtime-host PTYs only).
import { subscribeToRuntimeTerminalData as subscribeToOurRuntimeTerminalData } from '../../runtime-terminal-stream'
import { useAppStore } from '../../../store'

export type RemoteTerminalTransportCloseEvent = {
  recoverable: boolean
  retryWithBackoff?: boolean
  /** This stream stopped answering while the shared connection may be healthy. */
  stalled?: true
}

export type RuntimeTerminalDataSubscriptionOptions = {
  startAtLiveTail?: boolean
  onSnapshot?: (data: string, meta?: { pendingEscapeTailAnsi?: string }) => void
  onEnd?: () => void
  onError?: (message: string) => void
  onTransportClose?: (event: RemoteTerminalTransportCloseEvent) => void
}

export async function subscribeToRuntimeTerminalData(
  ptyId: string,
  clientId: string,
  watcher: (data: string) => void,
  options?: RuntimeTerminalDataSubscriptionOptions
): Promise<() => void> {
  return subscribeToOurRuntimeTerminalData(
    useAppStore.getState().settings,
    ptyId,
    clientId,
    watcher,
    options
  )
}
