import type { TuiAgent as UpstreamTuiAgent } from './agent-launch/catalog/tui-agent'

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
