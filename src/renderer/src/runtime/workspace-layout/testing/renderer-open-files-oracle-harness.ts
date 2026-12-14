// ORCA-1718 stand-in: upstream's E2E layout-cache oracle checks its main-owned layout path, which
// our build does not run, so the oracle is never enabled here.
export function isRendererLayoutCacheOracleEnabled(): boolean {
  return false
}

export function failRendererLayoutCacheOracle(
  check: string,
  context: string,
  diffs: readonly string[]
): never {
  throw new Error(`Layout cache oracle mismatch (${check}, ${context}): ${diffs.join('; ')}`)
}

export function verifyOpenFilesLazyScan(
  _state: unknown,
  _built: unknown,
  _keys: readonly string[],
  _actualFiles: readonly unknown[],
  _pendingEntities: ReadonlySet<string>
): void {}

export function createRendererLayoutCacheOracle(): {
  verify: (actual: unknown, frame: unknown) => void
} {
  return { verify: () => {} }
}
