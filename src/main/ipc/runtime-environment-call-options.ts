/** Upstream's per-call options for a paired runtime, as its window and transfers send them. */
export type RuntimeEnvironmentCallOptions = {
  /** Refuse the call when the paired runtime is no longer this one (a restart or replacement). */
  expectedEnvironmentRuntimeId?: string
  /** A poll, not the user. This build stops no WSL host when idle, so nothing changes. */
  background?: boolean
  /** The user asked for it. This build stops no WSL host when idle, so there is none to wake. */
  wake?: boolean
}
