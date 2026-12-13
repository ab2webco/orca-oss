// ORCA-1718 stand-in: our build does not move a tab's conversation between chat and terminal yet,
// so no workspace is a move target and the tab menus offer no move.
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

export function resolveAiVaultTargetWorkspacePath(
  _state: unknown,
  _workspaceId: string,
  _executionHostId?: ExecutionHostId
): string | null {
  return null
}
