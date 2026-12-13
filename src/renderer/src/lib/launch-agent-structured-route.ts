import { useAppStore } from '@/store'
import { workspaceKindForWorktreeId } from '../../../shared/agent-launch/contracts/workspace-launch-kind'
import { toUpstreamTuiAgent } from '../../../shared/tui-agent-upstream-boundary'
import { resolveAgentLaunchRoute } from '@/lib/agent-session/launch/routing/agent-launch-routing'
import { buildAgentLaunchRouteInput } from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import type { LaunchAgentInNewTabArgs as OurLaunchArgs } from '@/lib/launch-agent-in-new-tab'
import type { AgentTabLaunchOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-host-agents'

/** A new local Claude opens as upstream's structured chat; every other launch stays on our terminal path. */
export function launchesAsStructuredChat(args: OurLaunchArgs): boolean {
  // claude-zai runs the claude CLI against another endpoint, which the SDK session cannot do.
  if (args.agent === 'claude-zai') {
    return false
  }
  // A hand-picked account rides create through the preload's arm; a build without it keeps the terminal.
  const handPicked = args.claudeAccountId !== undefined || args.codexAccountId !== undefined
  if (
    handPicked &&
    typeof globalThis.window?.api?.runtime?.armStructuredCreateAccount !== 'function'
  ) {
    return false
  }
  const store = useAppStore.getState()
  const input = buildAgentLaunchRouteInput(store, {
    agent: toUpstreamTuiAgent(args.agent),
    workspace: {
      kind: workspaceKindForWorktreeId(args.worktreeId),
      worktreeId: args.worktreeId
    },
    prompt: args.prompt?.trim() ?? '',
    tuiCustomization: { cwd: args.initialCwd }
  })
  return resolveAgentLaunchRoute(input) === 'structured-native-chat'
}

export function launchAgentAsStructuredChat(args: OurLaunchArgs): AgentTabLaunchOutcome {
  if (args.claudeAccountId !== undefined || args.codexAccountId !== undefined) {
    window.api.runtime.armStructuredCreateAccount?.({
      worktreeId: args.worktreeId,
      claudeAccountId: args.claudeAccountId ?? undefined,
      codexAccountId: args.codexAccountId ?? undefined
    })
  }
  return launchAgentInNewTabWithOutcome({
    ...args,
    agent: toUpstreamTuiAgent(args.agent),
    requestId: crypto.randomUUID()
  })
}
