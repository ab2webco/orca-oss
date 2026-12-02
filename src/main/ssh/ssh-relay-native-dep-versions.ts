// The native addons the remote relay installs with npm. The Docker SSH E2E fixture pre-caches the
// same versions, and a unit test there keeps the two in step.
export const NODE_PTY_VERSION = '1.1.0'

export const RELAY_NATIVE_DEPS = {
  'node-pty': NODE_PTY_VERSION,
  '@parcel/watcher': '2.5.6'
} as const
