/** Whether two scopes of one project hold the same worktrees. */
export function sameWorktrees(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return a.size === b.size && [...a].every((id) => b.has(id))
}
