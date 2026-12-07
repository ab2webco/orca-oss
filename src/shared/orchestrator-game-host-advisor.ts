import type { HostAdvisor, HostAdvisorHooks, HostAdvisorModule } from './process-stats-types'

// Jev on each host as `diagnostics.memory` reports it (ORCA-1606): its switches and hooks are per
// host, so a host that still routes while another was turned off shows apart in `game fleet` and the
// Panel.

const MODULES: readonly HostAdvisorModule[] = ['off', 'shadow', 'active']
const HOOKS: readonly HostAdvisorHooks[] = ['none', 'global', 'accounts', 'both']

/** The host's advisor, or undefined from an older host or a shape this build cannot read. */
export function gameHostAdvisorOf(raw: unknown): HostAdvisor | undefined {
  if (typeof raw !== 'object' || raw === null) {
    return undefined
  }
  const { installed, router, hooks } = raw as Record<string, unknown>
  const module = MODULES.find((one) => one === router)
  const where = HOOKS.find((one) => one === hooks)
  return typeof installed === 'boolean' && module && where
    ? { installed, router: module, hooks: where }
    : undefined
}

/** Routing: its mod with the router on, or its Agent hooks, which route subagents on their own. */
export const gameHostAdvisorRoutes = (advisor: HostAdvisor): boolean =>
  (advisor.installed && advisor.router === 'active') || advisor.hooks !== 'none'

/** Nothing of the advisor on the host at all. */
export const gameHostAdvisorAbsent = (advisor: HostAdvisor): boolean =>
  !advisor.installed && advisor.hooks === 'none'

const ROUTER_TEXT: Readonly<Record<HostAdvisorModule, string>> = {
  off: 'router off',
  shadow: 'router measuring',
  active: 'router on'
}
const HOOKS_TEXT: Readonly<Record<HostAdvisorHooks, string>> = {
  none: 'no hooks',
  global: 'hooks global',
  accounts: 'hooks accounts',
  both: 'hooks global+accounts'
}

/** The CLI's words for it: whether it routes, then why. */
export function gameHostAdvisorText(advisor: HostAdvisor): string {
  if (gameHostAdvisorAbsent(advisor)) {
    return 'no advisor'
  }
  const router = advisor.installed ? ROUTER_TEXT[advisor.router] : 'no mod'
  const state = gameHostAdvisorRoutes(advisor) ? 'routing' : 'not routing'
  return `advisor ${state} (${router}, ${HOOKS_TEXT[advisor.hooks]})`
}
