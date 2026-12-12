import type { TuiAgent as UpstreamTuiAgent } from './agent-launch/catalog/tui-agent'

/** All AI coding agents Orca knows how to launch: upstream v1.4.304's agents plus our own.
 *  Used for the agent picker in the new-workspace flow and for the default-agent setting. */
export type TuiAgent = UpstreamTuiAgent | 'claude-zai' // Claude GLM (z.ai)
