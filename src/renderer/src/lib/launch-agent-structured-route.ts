import { useAppStore } from '@/store'
import { workspaceKindForWorktreeId } from '../../../shared/agent-launch/contracts/workspace-launch-kind'
import { resolveAgentLaunchRoute } from '@/lib/agent-session/launch/routing/agent-launch-routing'
import { buildAgentLaunchRouteInput } from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import { launchAgentInNewTabWithOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab'
import type { LaunchAgentInNewTabArgs as OurLaunchArgs } from '@/lib/launch-agent-in-new-tab'
import { ensureLocalRuntimeCapabilities } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import type { StructuredLaunchTerminal } from '@/lib/agent-session/launch/structured-agent-session-launch-admission'
import type { AgentTabLaunchOutcome } from '@/lib/agent-session/launch/new-tab/launch-agent-in-new-tab-host-agents'

// Why at load: upstream probes the local host at startup; ours never did, so every route read 'capability unknown'.
if (typeof window !== 'undefined' && window.api?.runtime) {
  void ensureLocalRuntimeCapabilities()
}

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
  // Owner's call (ORCA-1775): with Experimental > Chat UI off every agent opens as a terminal, whatever Open agents as says.
  if (store.settings?.experimentalNativeChat !== true) {
    return false
  }
  const input = buildAgentLaunchRouteInput(store, {
    agent: args.agent,
    workspace: {
      kind: workspaceKindForWorktreeId(args.worktreeId),
      worktreeId: args.worktreeId
    },
    prompt: args.prompt?.trim() ?? '',
    // Upstream's route reads Open agents as (agentDefaultSurface) and each agent's own Chat | CLI.
    tuiCustomization: { cwd: args.initialCwd }
  })
  return resolveAgentLaunchRoute(input) === 'structured-native-chat'
}

export function launchAgentAsStructuredChat(
  args: OurLaunchArgs,
  onHostDeclined: () => StructuredLaunchTerminal
): AgentTabLaunchOutcome {
  if (args.claudeAccountId !== undefined || args.codexAccountId !== undefined) {
    window.api.runtime.armStructuredCreateAccount?.({
      worktreeId: args.worktreeId,
      claudeAccountId: args.claudeAccountId ?? undefined,
      codexAccountId: args.codexAccountId ?? undefined
    })
  }
  return launchAgentInNewTabWithOutcome({
    ...args,
    agent: args.agent,
    // Upstream re-routes inside; only reached once our route chose chat, so it must not re-read its own default.
    preferredSurface: 'chat',
    onStructuredHostDeclined: onHostDeclined,
    requestId: crypto.randomUUID()
  })
}
