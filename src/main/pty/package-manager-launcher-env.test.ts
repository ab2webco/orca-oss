import { describe, expect, it } from 'vitest'
import { stripInheritedPackageManagerEnv } from './package-manager-launcher-env'

const corepackPnpmRunEnv = {
  PATH: '/opt/homebrew/bin:/usr/bin',
  HOME: '/Users/dev',
  COREPACK_ROOT: '/usr/local/lib/node_modules/corepack',
  COREPACK_ENABLE_AUTO_PIN: '0',
  INIT_CWD: '/src/orca',
  PNPM_SCRIPT_SRC_DIR: '/src/orca',
  npm_command: 'run-script',
  npm_config_user_agent: 'pnpm/10.24.0 npm/? node/v24.1.0 darwin arm64',
  npm_execpath: '/usr/local/lib/node_modules/corepack/dist/pnpm.js',
  npm_lifecycle_event: 'dev',
  npm_lifecycle_script: 'electron-vite dev',
  npm_package_name: 'orca',
  pnpm_config_verify_deps_before_run: 'false',
  NPM_TOKEN: 'user-secret'
}

describe('stripInheritedPackageManagerEnv', () => {
  it('drops the corepack and lifecycle env of a `pnpm run` launcher', () => {
    expect(stripInheritedPackageManagerEnv(corepackPnpmRunEnv)).toEqual({
      PATH: '/opt/homebrew/bin:/usr/bin',
      HOME: '/Users/dev',
      NPM_TOKEN: 'user-secret'
    })
  })

  it('treats a bare corepack shim launch as a launcher', () => {
    const env = { PATH: '/usr/bin', COREPACK_ROOT: '/corepack', COREPACK_HOME: '/c' }
    expect(stripInheritedPackageManagerEnv(env)).toEqual({ PATH: '/usr/bin' })
  })

  it("keeps the user's own npm config when no package manager launched Orca", () => {
    const env = {
      PATH: '/usr/bin',
      npm_config_registry: 'https://registry.example.test',
      COREPACK_ENABLE_STRICT: '0'
    }
    expect(stripInheritedPackageManagerEnv(env)).toEqual(env)
  })

  it('does not mutate the inherited env', () => {
    const env = { ...corepackPnpmRunEnv }
    stripInheritedPackageManagerEnv(env)
    expect(env).toEqual(corepackPnpmRunEnv)
  })
})
