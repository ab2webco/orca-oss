// ORCA-1718 stand-in: delegates the plain wake respawn to our lib/web-runtime-worktree-terminal-after-wake.
import type { WorktreeStartupPayload } from '@/lib/workspace/creation/worktree-startup-payload'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { ensureWebRuntimeWorktreeTerminalAfterWake as ensureOurWorktreeTerminalAfterWake } from '@/lib/web-runtime-worktree-terminal-after-wake'

/**
 * True only when a host-side startup was accepted. Ours cannot run a startup or agent on the host,
 * so those return false and the caller keeps its own startup path.
 */
export function ensureWebRuntimeWorktreeTerminalAfterWake(
  worktreeId: string,
  opts?: {
    runtimeEnvironmentId?: string | null
    startup?: WorktreeStartupPayload
    agent?: TuiAgent | null
    activate?: boolean
    /** The caller knows an unlisted workspace is empty: it just created it, or the host never answers. */
    unknownHostCountIsEmpty?: boolean
  }
): boolean {
  if (opts?.startup || opts?.agent) {
    return false
  }
  // Explicit null names a workspace without a runtime owner; ours would look the owner up again.
  if (opts && 'runtimeEnvironmentId' in opts && !opts.runtimeEnvironmentId) {
    return false
  }
  ensureOurWorktreeTerminalAfterWake(worktreeId)
  return false
}
