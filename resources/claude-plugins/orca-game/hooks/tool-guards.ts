import type { EngineInterface } from 'claude-code'

import { viewOf } from './fleet-sync'
import { isLeadStarted } from './lead-started'
import { isLeadWatchRunning } from './lead-watch-delivery'
import { isLeadWatchCommand, LEAD_WATCH_DENY } from './lead-watch-lines'
import { isSubagentTool, isTeammateSpawnOf, leadSubagentDenyOf } from './lead-subagent-guard'
import { isGhPrCreate, memberPrCapDeny } from './member-pr-cap-guard'

/**
 * The game's refusal for a tool call, or null to let it run. Why on tool.call: a managed plugin
 * (cc-plugin-sec-default) continues classic.PreToolUse past every mod, and tool.call runs above it.
 */
export async function gameToolDenyOf($: EngineInterface, call: object): Promise<string | null> {
  const tool = String(Reflect.get(call, 'tool'))
  // Why the test first: only a PR create pays for the host's check.
  if (tool === 'Bash' && isGhPrCreate(Reflect.get(call, 'command'))) {
    return memberPrCapDeny($)
  }
  if (
    (tool === 'Bash' || tool === 'Monitor') &&
    isLeadWatchRunning() &&
    isLeadWatchCommand(Reflect.get(call, 'command'))
  ) {
    return LEAD_WATCH_DENY
  }
  if (!isSubagentTool(tool)) {
    return null
  }
  const { state } = await viewOf($)
  return leadSubagentDenyOf({
    role: state?.role,
    isOrchestrator: await isLeadStarted($),
    tool,
    isTeammateSpawn: isTeammateSpawnOf(call),
    cli: (await $.env.get('ORCA_GAME_CLI').catch(() => undefined)) ?? 'orca'
  })
}
