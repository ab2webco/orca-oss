/**
 * The build replaces this with a hash of the daemon's chunk graph in every chunk that holds it
 * (config/build-plugins/daemon-bundle-fingerprint.ts). 64 characters, as long as the hash, so
 * source maps keep their columns.
 */
export const DAEMON_BUNDLE_FINGERPRINT_PLACEHOLDER =
  '__ORCA_DAEMON_BUNDLE_FINGERPRINT________________________________'

const stamped: string = DAEMON_BUNDLE_FINGERPRINT_PLACEHOLDER

/** The daemon code this build ships, or null in an unbuilt run (dev sources, tests). */
export function currentDaemonBundleFingerprint(): string | null {
  return /^[0-9a-f]{64}$/.test(stamped) ? stamped : null
}

/** The pid record and hello field naming this daemon's code; empty in an unbuilt run. */
export function bundleFingerprintField(): { bundleFingerprint?: string } {
  const bundleFingerprint = currentDaemonBundleFingerprint()
  return bundleFingerprint ? { bundleFingerprint } : {}
}
