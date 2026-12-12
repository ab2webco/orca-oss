// ORCA-1718 stand-in: no branch switch lands on our build (see worktree-git-owner-target.ts).
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

export function recordWorktreeBranchSwitchLanded(
  _worktreeId: string,
  _hostId: ExecutionHostId,
  _worktreePath: string
): void {}
