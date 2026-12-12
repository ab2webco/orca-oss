import type { TuiAgent as UpstreamTuiAgent } from './agent-launch/catalog/tui-agent'
import type { TuiAgent } from './tui-agent'

/** Upstream v1.4.304's agents our own lineage lacked; they joined our TuiAgent with the port. */
export const UPSTREAM_ONLY_TUI_AGENTS = [
  'codebuddy',
  'opencode2',
  'minimax-code',
  'qoder',
  'qoder-cn',
  'freebuff',
  'muse',
  'zcode',
  'dsh',
  'reasonix',
  'jcode'
] as const satisfies readonly UpstreamTuiAgent[]

export type UpstreamOnlyTuiAgent = (typeof UPSTREAM_ONLY_TUI_AGENTS)[number]

/** Our agent as upstream's copied code names it, for identity, status and display only. A claude-zai
 *  pane runs the claude CLI, so upstream reads it as Claude; never launch through this. */
export function toUpstreamTuiAgent(agent: TuiAgent): UpstreamTuiAgent {
  return agent === 'claude-zai' ? 'claude' : agent
}
