// ORCA-1718 stand-in: our app has no in-place branch switch, so no copy resolves a git owner and the
// chat composer keeps its plain branch chip instead of the switching picker.
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

export function useWorktreeGitOwnerTarget(
  _worktreeId: string,
  _hostId: ExecutionHostId
): RuntimeClientTarget | null {
  return null
}
