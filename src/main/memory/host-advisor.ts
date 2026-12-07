import { readFile, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { HostAdvisor, HostAdvisorModule } from '../../shared/process-stats-types'
import { readAdvisorHooks } from './host-advisor-hooks'

// Whether Jev (orca-supervisor) is installed on this host and its model router switched on
// (ORCA-1606). Its switches are per host, so each host reads its own and the lead shows them all.

const MOD_COPY = path.join('.claude', 'skills', 'orca-jev-mod-skills')
const MODULES_FILE = 'feature-modules.json'
const MODULES: readonly HostAdvisorModule[] = ['off', 'shadow', 'active']

type AdvisorEnv = Readonly<Record<string, string | undefined>>

/** Jev's config folder, as orca-supervisor's own `resolveConfigDir` places it on each platform. */
export function advisorConfigDirOf(
  home: string,
  platform: NodeJS.Platform,
  env: AdvisorEnv
): string {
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
export function advisorRouterOf(modulesJson: string | null): HostAdvisorModule {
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

/**
 * Installed means Jev's mod copy is where Claude Code loads it; uninstall removes it. Its Agent hooks
 * are read apart, since they stay in settings.json when its modules are turned off.
 */
export async function readHostAdvisor({
  accountsRoot,
  home = os.homedir(),
  platform = process.platform,
  env = process.env
}: {
  accountsRoot: string | null
  home?: string
  platform?: NodeJS.Platform
  env?: AdvisorEnv
}): Promise<HostAdvisor> {
  const file = path.join(advisorConfigDirOf(home, platform, env), MODULES_FILE)
  const [installed, modules, hooks] = await Promise.all([
    isDirectory(path.join(home, MOD_COPY)),
    readFile(file, 'utf8').catch(() => null),
    readAdvisorHooks(home, accountsRoot)
  ])
  return { installed, router: advisorRouterOf(modules), hooks }
}
