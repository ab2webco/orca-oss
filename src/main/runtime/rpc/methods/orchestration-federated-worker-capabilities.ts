import type { RuntimeStatus } from '../../../../shared/runtime-types'
import {
  GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY,
  GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY,
  ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_CONTROL_MAIL_PROTOCOL_VERSION,
  ORCHESTRATION_FEDERATION_CONTROL_MAIL_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_FAILED_MEMBER_MAIL_PROTOCOL_VERSION,
  ORCHESTRATION_FEDERATION_FAILED_MEMBER_MAIL_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_FOLLOW_UP_PROTOCOL_VERSION,
  ORCHESTRATION_FEDERATION_FOLLOW_UP_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_SCENE_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_LIFECYCLE_SETTLEMENT_PROTOCOL_VERSION,
  ORCHESTRATION_FEDERATION_LIFECYCLE_SETTLEMENT_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_ALLOWED_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_EXCLUDED_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_READINGS_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_MEMBER_REOPEN_PROTOCOL_VERSION,
  ORCHESTRATION_FEDERATION_MEMBER_REOPEN_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_RUNTIME_CAPABILITY
} from '../../../../shared/protocol-version'
import { orchestrationMigrationData } from '../../../../shared/orchestration-rpc-contract'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import type { WorkerStartInput } from './orchestration-worker-start-schema'
import { assertWorkerLaunchPreferencesRuntimeSupported } from './orchestration-worker-launch-preferences'

export type FederatedWorkerNegotiation = {
  federationProtocolVersion: 1 | 2 | 3 | 4 | 5 | 6
  /** Sent only to a host that confirmed it honors them; an older host strips the plan (ORCA-1603). */
  gameMember: {
    game?: true
    setupAdmission?: 'queue'
    gameEffortPlan?: WorkerStartInput['gameEffortPlan']
    mcpGrant?: string[]
    memberPermission?: WorkerStartInput['memberPermission']
  }
  /** An older host drops the lead's scene, so it is read only for a host that keeps it. */
  carriesGameScene: boolean
  /** The typed selector, sent only to a host that resolves it against its own roster. */
  memberAccount: { account?: string; allowedAccounts?: string[]; excludedAccounts?: string[] }
  /** `auto` on a host that fills its unread accounts from the home's readings (ORCA-1028). */
  sharesAccountReadings: boolean
  /** The unset policy's `auto` this host cannot honor, so its member keeps the host's global login. */
  keepsHostGlobalLogin: boolean
}

/** Refuses, before any effect, a host that cannot run this start as asked. */
export function negotiateFederatedWorkerStart(args: {
  status: RuntimeStatus
  serverName: string
  params: WorkerStartInput
}): FederatedWorkerNegotiation {
  const { status, serverName, params } = args
  const capabilities = status.capabilities ?? []
  if (!capabilities.includes(ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY)) {
    throw new OrchestrationError(
      'orchestration_migration_required',
      `Connected server ${serverName} does not support the current orchestration contract. No effects were applied.`,
      orchestrationMigrationData('runtime_capability_missing')
    )
  }
  if (!capabilities.includes(ORCHESTRATION_FEDERATION_RUNTIME_CAPABILITY)) {
    throw new OrchestrationError(
      'capability_unsupported',
      `Connected server ${serverName} does not support orchestration federation.`
    )
  }
  assertWorkerLaunchPreferencesRuntimeSupported({
    model: params.model,
    effort: params.effort,
    capabilities,
    serverName
  })
  if (params.mcpGrant && !capabilities.includes(GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY)) {
    throw new OrchestrationError(
      'capability_unsupported',
      `Connected server ${serverName} cannot limit a member's MCP servers (${GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY}); update Orca there, or launch without --mcp. No effects were applied.`,
      { capability: GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY }
    )
  }
  if (
    params.memberPermission &&
    !capabilities.includes(GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY)
  ) {
    throw new OrchestrationError(
      'capability_unsupported',
      `Connected server ${serverName} cannot deny a member push and merge (${GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY}); update Orca there, launch it on another host, or pass --permission default. No effects were applied.`,
      { capability: GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY }
    )
  }
  if (
    params.game &&
    !capabilities.includes(ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY)
  ) {
    throw new OrchestrationError(
      'capability_unsupported',
      `Connected server ${serverName} cannot run game members (${ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY}); update Orca there. No effects were applied.`,
      { capability: ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY }
    )
  }
  // Why member-account alone suffices: managed accounts come first; without global-login that host refuses `auto` only when it has none (ORCA-891).
  const keepsHostGlobalLogin =
    Boolean(params.remoteAccount && params.remoteAccountByDefault) &&
    !capabilities.includes(ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY)
  if (
    params.remoteAccount &&
    !keepsHostGlobalLogin &&
    !capabilities.includes(ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY)
  ) {
    throw new OrchestrationError(
      'capability_unsupported',
      `Connected server ${serverName} cannot pick a member account (${ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY}); update Orca there. No effects were applied.`,
      { capability: ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY }
    )
  }
  const allowedAccounts = params.remoteAccount === 'auto' ? params.remoteAllowedAccounts : undefined
  if (
    allowedAccounts &&
    !capabilities.includes(ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_ALLOWED_RUNTIME_CAPABILITY)
  ) {
    throw new OrchestrationError(
      'capability_unsupported',
      `Connected server ${serverName} cannot limit its account pick to this project's list (${ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_ALLOWED_RUNTIME_CAPABILITY}); name an allowed account with --account <email>, or update Orca there. No effects were applied.`,
      { capability: ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_ALLOWED_RUNTIME_CAPABILITY }
    )
  }
  const excludedAccounts = params.remoteExcludedAccounts
  // Why refuse: a host that drops the exclusion, or picks its own default, could start a reviewer on its author's account.
  if (excludedAccounts && (!params.remoteAccount || keepsHostGlobalLogin)) {
    throw new OrchestrationError(
      'invalid_argument',
      'remoteExcludedAccounts needs remoteAccount, so the host picks an account it can keep them out of.'
    )
  }
  if (
    excludedAccounts &&
    !capabilities.includes(ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_EXCLUDED_RUNTIME_CAPABILITY)
  ) {
    throw new OrchestrationError(
      'capability_unsupported',
      `Connected server ${serverName} cannot keep this member off ${excludedAccounts.join(', ')} (${ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_EXCLUDED_RUNTIME_CAPABILITY}); update Orca there, or start it on another host. No effects were applied.`,
      { capability: ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_EXCLUDED_RUNTIME_CAPABILITY }
    )
  }
  const supportsControlMail = capabilities.includes(
    ORCHESTRATION_FEDERATION_CONTROL_MAIL_RUNTIME_CAPABILITY
  )
  const supportsLifecycleSettlement =
    supportsControlMail &&
    capabilities.includes(ORCHESTRATION_FEDERATION_LIFECYCLE_SETTLEMENT_RUNTIME_CAPABILITY)
  const supportsMemberReopen =
    supportsLifecycleSettlement &&
    capabilities.includes(ORCHESTRATION_FEDERATION_MEMBER_REOPEN_RUNTIME_CAPABILITY)
  const supportsFollowUp =
    supportsMemberReopen &&
    capabilities.includes(ORCHESTRATION_FEDERATION_FOLLOW_UP_RUNTIME_CAPABILITY)
  const federationProtocolVersion =
    supportsFollowUp &&
    capabilities.includes(ORCHESTRATION_FEDERATION_FAILED_MEMBER_MAIL_RUNTIME_CAPABILITY)
      ? ORCHESTRATION_FEDERATION_FAILED_MEMBER_MAIL_PROTOCOL_VERSION
      : supportsFollowUp
        ? ORCHESTRATION_FEDERATION_FOLLOW_UP_PROTOCOL_VERSION
        : supportsMemberReopen
          ? ORCHESTRATION_FEDERATION_MEMBER_REOPEN_PROTOCOL_VERSION
          : supportsLifecycleSettlement
            ? ORCHESTRATION_FEDERATION_LIFECYCLE_SETTLEMENT_PROTOCOL_VERSION
            : supportsControlMail
              ? ORCHESTRATION_FEDERATION_CONTROL_MAIL_PROTOCOL_VERSION
              : 1
  return {
    federationProtocolVersion,
    gameMember: params.game
      ? {
          game: true,
          ...(params.setupAdmission ? { setupAdmission: params.setupAdmission } : {}),
          ...(params.gameEffortPlan &&
          capabilities.includes(ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_RUNTIME_CAPABILITY)
            ? { gameEffortPlan: params.gameEffortPlan }
            : {}),
          ...(params.mcpGrant ? { mcpGrant: params.mcpGrant } : {}),
          ...(params.memberPermission ? { memberPermission: params.memberPermission } : {})
        }
      : {},
    carriesGameScene:
      params.game === true &&
      capabilities.includes(ORCHESTRATION_FEDERATION_GAME_SCENE_RUNTIME_CAPABILITY),
    memberAccount:
      params.remoteAccount && !keepsHostGlobalLogin
        ? {
            account: params.remoteAccount,
            ...(allowedAccounts ? { allowedAccounts } : {}),
            ...(excludedAccounts ? { excludedAccounts } : {})
          }
        : {},
    sharesAccountReadings:
      params.remoteAccount === 'auto' &&
      !keepsHostGlobalLogin &&
      capabilities.includes(ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_READINGS_RUNTIME_CAPABILITY),
    keepsHostGlobalLogin
  }
}
