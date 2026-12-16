import { normalizeRuntimePathForComparison } from '../../shared/cross-platform-path'

/** Whether two paths name the same folder: equal, never a prefix of each other. */
export function isSameWorkspacePath(left: string, right: string): boolean {
  // Why: a worktree id carries C:/x while Claude and Codex record C:\x; the key folds both.
  return normalizeRuntimePathForComparison(left) === normalizeRuntimePathForComparison(right)
}
