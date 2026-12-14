// ORCA-1718 stand-in: delegates runtime-host terminal creation to our runtime/web-runtime-session.
import { createWebRuntimeSessionTerminal as createOurWebRuntimeSessionTerminal } from '../../web-runtime-session'
import { isWebRuntimeSessionActive } from '../../web-session-tabs-sync/identity/web-runtime-session-environment'
import { translate } from '../../../i18n/i18n'
import { isTuiAgent } from '../../../../../shared/tui-agent-config'
import type {
  CreatedWebRuntimeSessionTerminal,
  CreateWebRuntimeSessionTerminalOnHostArgs
} from './terminal-create-contracts'

type OurCreateArgs = Parameters<typeof createOurWebRuntimeSessionTerminal>[0]

/**
 * Our create returns no host tab id, so callers that deliver a prompt into the new tab cannot.
 * shell, trustWorktreeId, sessionOptions, extraAgentArgs and legacyAgentLaunch are not forwarded.
 */
export async function createWebRuntimeSessionTerminalResult(
  args: CreateWebRuntimeSessionTerminalOnHostArgs
): Promise<CreatedWebRuntimeSessionTerminal> {
  const environmentId = args.environmentId?.trim() || null
  // Why here: ours falls back to the focused host for a null id, routing a local workspace there.
  if (!environmentId || !isWebRuntimeSessionActive(environmentId)) {
    return {
      outcome: {
        status: 'failed',
        message: translate(
          'auto.runtime.webRuntimeSession.remoteHostDisconnected',
          'The workspace is not connected to a remote Orca Lab host.'
        )
      }
    }
  }
  // Why drop the agent: our agent path rebuilds the launch on the host and would discard a prepared command.
  // Agents our catalog lacks are dropped too: our host cannot launch them.
  const agentFields: Pick<OurCreateArgs, 'agent' | 'launchAgent'> = args.preparedAgentCommand
    ? {}
    : {
        ...(isTuiAgent(args.agent) ? { agent: args.agent } : {}),
        ...(isTuiAgent(args.launchAgent) ? { launchAgent: args.launchAgent } : {})
      }
  const outcome = await createOurWebRuntimeSessionTerminal({
    worktreeId: args.worktreeId,
    environmentId,
    ...agentFields,
    ...(args.afterTabId ? { afterTabId: args.afterTabId } : {}),
    ...(args.targetGroupId ? { targetGroupId: args.targetGroupId } : {}),
    ...(args.command !== undefined ? { command: args.command } : {}),
    ...(args.cwd ? { cwd: args.cwd } : {}),
    ...(args.env ? { env: args.env } : {}),
    ...(args.envToDelete ? { envToDelete: args.envToDelete } : {}),
    ...(args.startupCommandDelivery ? { startupCommandDelivery: args.startupCommandDelivery } : {}),
    ...(args.launchConfig ? { launchConfig: args.launchConfig } : {}),
    ...(args.launchToken ? { launchToken: args.launchToken } : {}),
    ...(args.agentSessionKind ? { agentSessionKind: args.agentSessionKind } : {}),
    ...(args.prompt !== undefined ? { prompt: args.prompt } : {}),
    ...(args.promptDelivery ? { promptDelivery: args.promptDelivery } : {}),
    ...(args.agentArgs !== undefined ? { agentArgs: args.agentArgs } : {}),
    ...(args.launchPreferences ? { launchPreferences: args.launchPreferences } : {}),
    ...(args.providerSession ? { providerSession: args.providerSession } : {}),
    ...(args.viewMode ? { viewMode: args.viewMode } : {}),
    ...(args.activate !== undefined ? { activate: args.activate } : {}),
    ...(args.selectWorktree !== undefined ? { selectWorktree: args.selectWorktree } : {})
  })
  return { outcome, ...(outcome.status === 'failed' ? { hostFailed: true as const } : {}) }
}
