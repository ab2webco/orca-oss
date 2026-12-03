// The env `pnpm run dev` through the corepack shim leaves in Orca's process (ORCA-714).
export const PNPM_COREPACK_LAUNCHER_ENV: Record<string, string> = {
  COREPACK_ROOT: '/usr/local/lib/node_modules/corepack',
  COREPACK_ENABLE_AUTO_PIN: '0',
  INIT_CWD: '/src/orca',
  PNPM_SCRIPT_SRC_DIR: '/src/orca',
  npm_command: 'run-script',
  npm_config_user_agent: 'pnpm/10.24.0 npm/? node/v24.1.0 darwin arm64',
  npm_execpath: '/usr/local/lib/node_modules/corepack/dist/pnpm.js',
  npm_lifecycle_event: 'dev',
  pnpm_config_verify_deps_before_run: 'false'
}

/** Run `fn` with the corepack launcher env set on process.env, then restore the previous values. */
export async function withPackageManagerLauncherEnv<T>(fn: () => T | Promise<T>): Promise<T> {
  const previous = new Map<string, string | undefined>()
  for (const [key, value] of Object.entries(PNPM_COREPACK_LAUNCHER_ENV)) {
    previous.set(key, process.env[key])
    process.env[key] = value
  }
  try {
    return await fn()
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = value
      }
    }
  }
}

/** Keys of the launcher env that reached `env`; empty when every one was stripped. */
export function leakedLauncherEnvKeys(env: Record<string, string | undefined>): string[] {
  return Object.keys(PNPM_COREPACK_LAUNCHER_ENV).filter((key) => env[key] !== undefined)
}
