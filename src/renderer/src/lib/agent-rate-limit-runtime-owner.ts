import type { AutoSwitchRateLimitAgent } from '../../../shared/agent-rate-limit-detection'
import { isRuntimeDrivenClaudeLimitSwitch } from '../../../shared/claude-limit-switch-owner'
import { useAppStore } from '@/store'
import { getRemoteRuntimePtyEnvironmentId } from '@/runtime/runtime-terminal-stream'
import { resolveClaudeSessionBackingAccount } from './agent-rate-limit-failover'

/**
 * True when the local runtime, not this window, moves the pane off its spent
 * account at turn end (ORCA-1683): the window then stays out so the pane is
 * never switched twice.
 */
export async function isLimitSwitchDrivenByRuntime(args: {
  agent: AutoSwitchRateLimitAgent
  ptyId: string
  connectionId: string | null
}): Promise<boolean> {
  if (
    args.agent !== 'claude' ||
    args.connectionId ||
    getRemoteRuntimePtyEnvironmentId(args.ptyId)
  ) {
    return false
  }
  const { info, isCustomEndpoint } = await resolveClaudeSessionBackingAccount(args.ptyId)
  return isRuntimeDrivenClaudeLimitSwitch({
    injectedAccountId: info?.injected ? info.accountId : null,
    sourceIsCustomEndpoint: isCustomEndpoint,
    failoverAccountConfigured: Boolean(useAppStore.getState().settings?.rateLimitFailoverAccountId)
  })
}
