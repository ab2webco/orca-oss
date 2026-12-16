import type { TuiAgent } from '../../shared/tui-agent'

/** Agent Teams runs the Claude CLI, so an update of Claude must treat its terminals as Claude. */
export function agentProcessFamilyOf(agent: TuiAgent | null | undefined): string | undefined {
  return agent === 'claude-agent-teams' ? 'claude' : (agent ?? undefined)
}
