// Ours at upstream's path: only the release-pin types. This build installs no managed runtime, so
// upstream's download, reclaim and liveness code stays out; the agent CLI update only reads the pin.

export type ManagedRuntimeMember = { path: string; sha256: string; bytes: number }

export type ManagedRuntimePin = {
  version: string
  url: string
  archiveBytes: number
  archiveSha256: string
} & (
  | { format?: 'zip' | 'file'; members: readonly ManagedRuntimeMember[] }
  | { format: 'tar.gz' | 'zip' | 'file'; executables: readonly string[] }
)

export type ManagedRuntime = {
  label: string
  root(dataDirectory: string): string
  pin(): ManagedRuntimePin | null
  pinWithFreshness?(): { value: ManagedRuntimePin | null; fresh: boolean }
  /** Runtimes that follow a published latest release look it up here; pin() answers from it. */
  refreshPin?(signal?: AbortSignal): Promise<void>
  /** Marks any cached pin stale so the next refreshPin looks up again, keeping the last pin until it answers. */
  invalidatePin?(): void
}
