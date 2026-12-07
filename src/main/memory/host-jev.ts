import { readFile, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { HostJev, HostJevModule } from '../../shared/process-stats-types'

// Whether Jev (orca-supervisor) is installed on this host and its model router switched on
// (ORCA-1606). Its switches are per host, so each host reads its own and the lead shows them all.

const MOD_COPY = path.join('.claude', 'skills', 'orca-jev-mod-skills')
const MODULES_FILE = 'feature-modules.json'
const MODULES: readonly HostJevModule[] = ['off', 'shadow', 'active']

type JevEnv = Readonly<Record<string, string | undefined>>

/** Jev's config folder, as orca-supervisor's own `resolveConfigDir` places it on each platform. */
export function jevConfigDirOf(home: string, platform: NodeJS.Platform, env: JevEnv): string {
  if (env.ORCA_SUPERVISOR_CONFIG_DIR) {
    return env.ORCA_SUPERVISOR_CONFIG_DIR
  }
  if (platform === 'win32') {
    return path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'orca-supervisor')
  }
  if (platform === 'linux' && env.XDG_CONFIG_HOME) {
    return path.join(env.XDG_CONFIG_HOME, 'orca-supervisor')
  }
  return path.join(home, '.config', 'orca-supervisor')
}

/** The router module's state; a missing or malformed file is `active`, as Jev itself reads it. */
export function jevRouterOf(modulesJson: string | null): HostJevModule {
  try {
    const value: unknown = JSON.parse(modulesJson ?? '{}')?.modules?.['model-router']
    return MODULES.find((one) => one === value) ?? 'active'
  } catch {
    return 'active'
  }
}

const isDirectory = (at: string): Promise<boolean> =>
  stat(at).then(
    (found) => found.isDirectory(),
    () => false
  )

/** Installed means Jev's mod copy is where Claude Code loads it; uninstall removes it. */
export async function readHostJev(
  home = os.homedir(),
  platform: NodeJS.Platform = process.platform,
  env: JevEnv = process.env
): Promise<HostJev> {
  if (!(await isDirectory(path.join(home, MOD_COPY)))) {
    return { installed: false }
  }
  const file = path.join(jevConfigDirOf(home, platform, env), MODULES_FILE)
  const modules = await readFile(file, 'utf8').catch(() => null)
  return { installed: true, router: jevRouterOf(modules) }
}
