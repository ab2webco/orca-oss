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

/**
 * Why hidden: a read-only list of servers did nothing for the owner; Connectors comes back with a
 * per-member on/off switch once the stored grant and its RPC are in (ORCA-1669 part 2).
 */
export const AGENT_CONNECTORS_TAB_SHOWN = false
/**
 * The agent's own tabs lead the strip (Home, Bandeja, PRs, Chats, Files), then the other built-ins,
 * then plugins. Why Bandeja and PRs: each is the team's one home of its messages or its PRs (ORCA-1652).
 */
const AGENT_FIRST = AGENT_CONNECTORS_TAB_SHOWN
  ? ['agent', 'agent-inbox', 'agent-prs', 'agent-connectors', 'vault', 'explorer']
  : ['agent', 'agent-inbox', 'agent-prs', 'vault', 'explorer']
/** Why left out: the lead's Home is the team overview now (ORCA-1652 coherence audit). */
const AGENT_LEAVES_OUT = AGENT_CONNECTORS_TAB_SHOWN ? ['team'] : ['team', 'agent-connectors']

export function agentRightSidebarItemOrder(ids: readonly string[]): string[] {
  const rest = ids.filter((id) => !AGENT_FIRST.includes(id) && !AGENT_LEAVES_OUT.includes(id))
  const builtIns = rest.filter((id) => !id.startsWith('plugin:'))
  const plugins = rest.filter((id) => id.startsWith('plugin:'))
  return [...AGENT_FIRST, ...builtIns, ...plugins]
}
