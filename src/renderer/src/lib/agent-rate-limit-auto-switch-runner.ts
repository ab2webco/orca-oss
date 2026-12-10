import type { AutoSwitchRateLimitAgent } from '../../../shared/agent-rate-limit-detection'
import type { AgentProviderSessionMetadata } from '../../../shared/agent-session-resume'
import type {
  ClaudeLivePtyAccountInfo,
  ManagedPtyAccountOwner
} from '../../../shared/managed-account-types'
import {
  resolveTuiAgentLaunchArgs,
  resolveTuiAgentLaunchEnv
} from '../../../shared/tui-agent-launch-defaults'
import { useAppStore } from '@/store'
import { sendRuntimePtyInputVerified } from '@/runtime/runtime-terminal-inspection'
import { translate } from '@/i18n/i18n'
import { buildAgentResumeStartupPlan } from './tui-agent-startup'
import {
  assessSourceAccountQuota,
  selectAutoSwitchAccount
} from '../../../shared/agent-rate-limit-account-choice'
import {
  loadAccountsSnapshot,
  loadManagedPtyAccountOwner,
  selectAccount,
  type AccountsSnapshotResult
} from './agent-rate-limit-account-snapshot'
import {
  stopForegroundAgent,
  waitForAgentReadyInput,
  waitForResumedAgent
} from './agent-rate-limit-terminal-control'
import { resolveAgentRateLimitResumePlatform } from './agent-rate-limit-resume-platform'
import { resolveClaudeSessionBackingAccount } from './agent-rate-limit-failover'
import { isLimitSwitchDrivenByRuntime } from './agent-rate-limit-runtime-owner'
import {
  errorMessage,
  failure,
  tryLastResortFailover,
  tryPinnedManagedSwitch,
  type AgentRateLimitAutoSwitchResult
} from './agent-rate-limit-auto-switch-routing'

/** Runs the stop/switch/resume/continue flow for a detected account-limit event. */
export async function runAgentRateLimitAutoSwitch(args: {
  ptyId: string
  worktreeId: string
  agent: AutoSwitchRateLimitAgent
  providerSession: AgentProviderSessionMetadata
  connectionId: string | null
  onRelaunchStarting?: () => void
}): Promise<AgentRateLimitAutoSwitchResult> {
  const settings = useAppStore.getState().settings
  if (settings?.autoSwitchRateLimitedAccounts !== true) {
    return failure(
      'disabled',
      translate('auto.lib.agentRateLimitAutoSwitchRunner.07ff1f8806', 'Auto-switch is disabled.')
    )
  }
  if (await isLimitSwitchDrivenByRuntime(args)) {
    return failure('runtime-owned', '')
  }
  if (args.connectionId) {
    return failure(
      'ssh',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.7e5d87791a',
        'Auto-switch is not available for SSH terminals because account auth lives on the remote host.'
      )
    )
  }

  // Why: a custom-endpoint (gateway) session — e.g. z.ai/GLM — genuinely runs
  // out of quota, but its own endpoint universe has no second account. It can
  // still fail over to a Claude OAuth account that has quota (via the pinned
  // relaunch path, since the endpoint pin is an injected session). Only when no
  // such candidate exists do we leave it untouched — never Ctrl+C a gateway
  // session with nowhere to go (see the no-candidate branch below).
  let snapshot: AccountsSnapshotResult
  try {
    snapshot = await loadAccountsSnapshot({ agent: args.agent, ptyId: args.ptyId })
  } catch (error) {
    return failure(
      'switch-failed',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.65e8e278a4',
        'Could not inspect managed accounts: {{value0}}',
        { value0: errorMessage(error) }
      )
    )
  }
  let owner: ManagedPtyAccountOwner
  try {
    owner = await loadManagedPtyAccountOwner({
      agent: args.agent,
      ptyId: args.ptyId,
      snapshot
    })
  } catch {
    return failure(
      'source-quota-unknown',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.sourceOwnerUnknown',
        'Could not verify which managed account owns this terminal, so Orca Lab left it unchanged.'
      )
    )
  }
  if (!owner.known) {
    return failure(
      'source-quota-unknown',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.sourceOwnerUnknown',
        'Could not verify which managed account owns this terminal, so Orca Lab left it unchanged.'
      )
    )
  }

  let livePtyAccount: ClaudeLivePtyAccountInfo | null = null
  if (args.agent === 'claude' && snapshot.target.kind === 'local') {
    livePtyAccount = (await resolveClaudeSessionBackingAccount(args.ptyId)).info
  }
  const providerTarget =
    args.agent === 'claude'
      ? snapshot.accounts.rateLimits.claudeTarget
      : snapshot.accounts.rateLimits.codexTarget
  const target =
    snapshot.target.kind === 'environment'
      ? { runtime: 'host' as const, wslDistro: null }
      : providerTarget
  if (!owner.customEndpoint) {
    const sourceQuota = assessSourceAccountQuota({
      agent: args.agent,
      accounts: snapshot.accounts,
      target,
      sourceAccountId: owner.accountId,
      verifiedAfter: snapshot.quotaRefreshStartedAt
    })
    if (sourceQuota !== 'exhausted') {
      return failure(
        sourceQuota === 'available' ? 'source-has-quota' : 'source-quota-unknown',
        sourceQuota === 'available'
          ? translate(
              'auto.lib.agentRateLimitAutoSwitchRunner.sourceHasQuota',
              'The account that owns this terminal still has quota, so Orca Lab ignored the terminal text.'
            )
          : translate(
              'auto.lib.agentRateLimitAutoSwitchRunner.sourceQuotaUnknown',
              'The owning account quota is unavailable or stale, so Orca Lab left the terminal unchanged.'
            )
      )
    }
  }
  const candidate = selectAutoSwitchAccount({
    agent: args.agent,
    accounts: snapshot.accounts,
    target,
    sourceAccountId: owner.accountId
  })
  if (!candidate) {
    // Why: a custom-endpoint source can only fail over to a Claude OAuth account
    // that has quota; with none available there is nowhere to switch, so leave
    // the gateway session untouched rather than routing to an endpoint failover
    // pin (which would just land on another quota-less custom endpoint).
    if (owner.customEndpoint) {
      return failure(
        'custom-endpoint-session',
        translate(
          'auto.lib.agentRateLimitAutoSwitchRunner.customEndpointSession',
          'This session runs on a custom endpoint account; its errors are not Anthropic account limits.'
        )
      )
    }
    const failoverOutcome = await tryLastResortFailover({
      worktreeId: args.worktreeId,
      ptyId: args.ptyId,
      agent: args.agent,
      providerSession: args.providerSession,
      snapshot,
      livePtyAccount
    })
    if (failoverOutcome) {
      return failoverOutcome
    }
    return failure(
      'no-account',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.d823b157d5',
        'No managed {{value0}} account with available quota was found.',
        { value0: args.agent === 'claude' ? 'Claude' : 'Codex' }
      )
    )
  }

  const willAttemptPinnedRelaunch =
    args.agent === 'claude' &&
    snapshot.target.kind === 'local' &&
    livePtyAccount?.injected === true &&
    snapshot.accounts.claude.accounts.some((account) => account.id === candidate.accountId)
  if (willAttemptPinnedRelaunch) {
    args.onRelaunchStarting?.()
  }
  const pinnedSwitch = await tryPinnedManagedSwitch({
    worktreeId: args.worktreeId,
    ptyId: args.ptyId,
    agent: args.agent,
    providerSession: args.providerSession,
    snapshot,
    candidate,
    livePtyAccount
  })
  if (pinnedSwitch) {
    return pinnedSwitch
  }

  let platform: NodeJS.Platform
  try {
    platform = await resolveAgentRateLimitResumePlatform({
      target: snapshot.target,
      accountTarget: candidate.target
    })
  } catch (error) {
    return failure(
      'resume-failed',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.a939f58b30',
        'Could not resolve the resume platform: {{value0}}',
        { value0: errorMessage(error) }
      )
    )
  }
  const localSettings = snapshot.target.kind === 'local' ? settings : null
  const resumePlan = buildAgentResumeStartupPlan({
    agent: args.agent,
    providerSession: args.providerSession,
    cmdOverrides: localSettings?.agentCmdOverrides ?? {},
    agentArgs: resolveTuiAgentLaunchArgs(args.agent, localSettings?.agentDefaultArgs),
    agentEnv: resolveTuiAgentLaunchEnv(args.agent, localSettings?.agentDefaultEnv),
    platform
  })
  if (!resumePlan) {
    return failure(
      'resume-failed',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.79751c2c2d',
        'Could not build a resume command for the limited agent session.'
      )
    )
  }

  args.onRelaunchStarting?.()
  const stopped = await stopForegroundAgent({
    settings,
    ptyId: args.ptyId,
    agent: args.agent,
    expectedProcess: resumePlan.expectedProcess
  })
  if (!stopped) {
    return failure(
      'stop-failed',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.13668a6034',
        'The limited agent did not exit after Ctrl+C, so Orca Lab left the terminal untouched.'
      )
    )
  }

  try {
    await selectAccount({
      agent: args.agent,
      runtimeTarget: snapshot.target,
      candidate
    })
  } catch (error) {
    return failure('switch-failed', errorMessage(error))
  }

  const launched = await sendRuntimePtyInputVerified(
    useAppStore.getState().settings,
    args.ptyId,
    `${resumePlan.launchCommand}\r`
  )
  if (!launched) {
    return failure(
      'resume-failed',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.9553d26436',
        'The terminal did not accept the resume command after switching accounts.'
      )
    )
  }

  const resumed = await waitForResumedAgent({
    settings: useAppStore.getState().settings,
    ptyId: args.ptyId,
    agent: args.agent,
    expectedProcess: resumePlan.expectedProcess
  })
  if (!resumed) {
    return failure(
      'resume-failed',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.13ccffb514',
        'The resumed agent did not take over the terminal in time.'
      )
    )
  }

  await waitForAgentReadyInput()
  const continued = await sendRuntimePtyInputVerified(
    useAppStore.getState().settings,
    args.ptyId,
    'continue\r'
  )
  if (!continued) {
    return failure(
      'continue-failed',
      translate(
        'auto.lib.agentRateLimitAutoSwitchRunner.65d1f14b75',
        'The resumed agent did not accept the continue command.'
      )
    )
  }

  return { ok: true, agent: args.agent, accountLabel: candidate.label }
}
