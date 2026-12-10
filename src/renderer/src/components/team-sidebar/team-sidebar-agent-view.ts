import type { TeamSidebarSelection } from './team-sidebar-model'

export type TeamSidebarAgentSelection = Extract<TeamSidebarSelection, { kind: 'lead' | 'member' }>

/**
 * The lead or member the right sidebar is about. It holds while the workspace the selection
 * opened stays active; opening another workspace lets it go, as upstream's bot view does.
 */
export function teamSidebarAgentOf(
  selection: TeamSidebarSelection | null,
  anchorWorktreeId: string | null,
  activeWorktreeId: string | null
): TeamSidebarAgentSelection | null {
  if (!selection || selection.kind === 'project') {
    return null
  }
  return anchorWorktreeId === activeWorktreeId ? selection : null
}

/** The agent's own tabs lead the strip (Home, Connectors, Chats, Files), then the other built-ins, then plugins. */
const AGENT_FIRST = ['agent', 'agent-connectors', 'vault', 'explorer']
/** Why left out: the lead's Home is the team overview now (ORCA-1652 coherence audit). */
const AGENT_LEAVES_OUT = ['team']

export function agentRightSidebarItemOrder(ids: readonly string[]): string[] {
  const rest = ids.filter((id) => !AGENT_FIRST.includes(id) && !AGENT_LEAVES_OUT.includes(id))
  const builtIns = rest.filter((id) => !id.startsWith('plugin:'))
  const plugins = rest.filter((id) => id.startsWith('plugin:'))
  return [...AGENT_FIRST, ...builtIns, ...plugins]
}
