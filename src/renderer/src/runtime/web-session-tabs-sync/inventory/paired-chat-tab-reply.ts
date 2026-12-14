// ORCA-1718 stand-in: materializes a paired chat's tab by re-listing its worktree through our mirror.
import { refreshWebRuntimeSessionTabsSnapshot } from './web-runtime-session-snapshot'

// Ours applies whatever the host lists; the session id and frame floor only fence upstream's chat-link wait.
export async function readPairedChatTab(args: {
  environmentId: string
  worktreeId: string
  sessionId: string
  timeoutMs: number
  minimumReceivedFrame?: number
  signal: AbortSignal
  current: () => boolean
}): Promise<void> {
  const { environmentId, worktreeId, current, signal } = args
  if (signal.aborted || !current()) {
    return
  }
  await refreshWebRuntimeSessionTabsSnapshot(environmentId, worktreeId, {
    acceptCurrentSnapshot: true,
    isCurrent: () => !signal.aborted && current()
  })
}
