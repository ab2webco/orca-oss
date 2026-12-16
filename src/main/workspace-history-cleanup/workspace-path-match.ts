function trimmed(value: string): string {
  return value.length > 1 ? value.replace(/[\\/]+$/, '') : value
}

/** Whether two paths name the same folder: equal, never a prefix of each other. */
export function isSameWorkspacePath(left: string, right: string): boolean {
  const a = trimmed(left)
  const b = trimmed(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}
