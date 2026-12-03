// Set only by a package-manager script run or the corepack shim, never by a user's own shell.
const LAUNCHER_SIGNATURE_KEYS = [
  'npm_config_user_agent',
  'npm_lifecycle_event',
  'npm_execpath',
  'COREPACK_ROOT'
] as const

const LAUNCHER_KEY_PREFIXES = ['npm_', 'pnpm_config_', 'COREPACK_'] as const
const LAUNCHER_EXACT_KEYS = new Set(['INIT_CWD', 'PNPM_SCRIPT_SRC_DIR'])

function isPackageManagerLauncherKey(key: string): boolean {
  // Why: case-sensitive so a user's NPM_TOKEN (read by .npmrc) is never treated as launcher env.
  return (
    LAUNCHER_EXACT_KEYS.has(key) || LAUNCHER_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))
  )
}

/** Return a copy of an inherited environment without the package-manager env of whatever launched Orca. */
export function stripInheritedPackageManagerEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  // Why: `pnpm run dev` through corepack leaks COREPACK_ROOT and npm_* lifecycle vars into
  // Orca's env; with COREPACK_ROOT set, pnpm refuses to switch to the repo's packageManager
  // (ERR_PNPM_BAD_PM_VERSION, ORCA-714). Without a launcher signature the vars are the
  // user's own (e.g. a Linux desktop session's npm_config_registry) and are kept.
  if (!LAUNCHER_SIGNATURE_KEYS.some((key) => env[key] !== undefined)) {
    return env
  }
  const next: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(env)) {
    if (!isPackageManagerLauncherKey(key)) {
      next[key] = value
    }
  }
  return next
}
