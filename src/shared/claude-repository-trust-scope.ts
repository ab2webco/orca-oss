import { isWindowsAbsolutePathLike, normalizeRuntimePathSeparators } from './cross-platform-path'

/**
 * Whether trusting `path` as a worktree's repository would trust far more than a repository:
 * a filesystem or drive root, a top-level folder, a home folder or anything above `home`.
 * Claude's trust passes down to subfolders, so such a grant would cover a whole home or disk (ORCA-1798).
 */
export function isTooBroadForRepositoryTrust(path: string, home?: string | null): boolean {
  const segmentsOf = (value: string): string[] => {
    const normalized = normalizeRuntimePathSeparators(value)
    const withoutDrive = isWindowsAbsolutePathLike(normalized)
      ? normalized.replace(/^[A-Za-z]:/, '')
      : normalized
    return withoutDrive.split('/').filter((segment) => segment.length > 0 && segment !== '.')
  }
  const segments = segmentsOf(path)
  if (segments.some((segment) => segment === '..') || segments.length <= 1) {
    return true
  }
  if (segments.length === 2 && /^(users|home)$/i.test(segments[0])) {
    return true
  }
  if (!home) {
    return false
  }
  const homeSegments = segmentsOf(home)
  const sameCase = isWindowsAbsolutePathLike(normalizeRuntimePathSeparators(path))
    ? (value: string): string => value.toLowerCase()
    : (value: string): string => value
  return (
    segments.length <= homeSegments.length &&
    segments.every((segment, index) => sameCase(segment) === sameCase(homeSegments[index]))
  )
}
