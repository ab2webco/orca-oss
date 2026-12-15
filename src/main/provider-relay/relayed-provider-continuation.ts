// Ours at upstream's path (ORCA-1728): the continuation hook shape upstream's verbatim Codex relay
// rules declare. This repo runs no daemon relay, so nothing reads it.
export type ProviderRelayItemContinuation = {
  item(
    line: string
  ): { key: string; start: boolean; end: boolean; follows?: boolean; inPlace?: boolean } | null
  rekey(line: string, tag: string): string
  start(line: string, tag: string): string
  cut?(line: string): string
  finish?(line: string, tag: string): string[]
  openGroup?: string | readonly string[]
  openAt?(result: unknown): string[] | null
  awaits?(key: string): boolean
  settles?(line: string): string | null
  mayResume?(): boolean
}
