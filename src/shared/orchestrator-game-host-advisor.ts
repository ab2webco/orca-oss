import type { HostAdvisor, HostAdvisorModule } from './process-stats-types'

// Jev on each host as `diagnostics.memory` reports it (ORCA-1606): its switches are per host, so a
// host that still routes while another was turned off shows apart in `game fleet` and the Panel.

const MODULES: readonly HostAdvisorModule[] = ['off', 'shadow', 'active']

/** The host's Jev, or undefined from an older host or a shape this build cannot read. */
export function gameHostAdvisorOf(raw: unknown): HostAdvisor | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined
  }
  const { installed, router } = raw as Record<string, unknown>
  if (installed === false) {
    return { installed: false }
  }
  const module = MODULES.find((one) => one === router)
  return installed === true && module ? { installed: true, router: module } : undefined
}

/** Whether Jev can route this host's sessions: installed with its router module on. */
export const gameHostAdvisorRoutes = (advisor: HostAdvisor): boolean =>
  advisor.installed && advisor.router === 'active'

const ROUTER_TEXT: Readonly<Record<HostAdvisorModule, string>> = {
  off: 'advisor router off',
  shadow: 'advisor router measuring',
  active: 'advisor router on'
}

/** The CLI's words for it. */
export const gameHostAdvisorText = (advisor: HostAdvisor): string =>
  advisor.installed ? ROUTER_TEXT[advisor.router] : 'no advisor'
