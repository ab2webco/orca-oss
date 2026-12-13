import type { AgentMcpServer, McpAgent } from '../../../../shared/agent-mcp-servers'

export const MCP_AGENT_LABELS: Record<McpAgent, string> = { claude: 'Claude', codex: 'Codex' }

export type AgentMcpServerRow = {
  key: string
  agent: McpAgent
  name: string
  agentLabel: string
  /** The last folder of the project the server is scoped to; null for the agent's global config. */
  projectName: string | null
}

const projectNameOf = (path: string): string => {
  const parts = path.split(/[\\/]+/).filter(Boolean)
  return parts.at(-1) ?? path
}

/** Rows in the order the agents list them: global servers before project-scoped ones, per agent. */
export function agentMcpServerRowsOf(servers: readonly AgentMcpServer[]): AgentMcpServerRow[] {
  return servers.map((server, index) => ({
    key: `${server.agent}:${server.project ?? ''}:${server.name}:${index}`,
    agent: server.agent,
    name: server.name,
    agentLabel: MCP_AGENT_LABELS[server.agent],
    projectName: server.project === null ? null : projectNameOf(server.project)
  }))
}

/** "Claude: 9, Codex: 2": the agents that list at least one server, with their counts. */
export function agentMcpServerCountsOf(servers: readonly AgentMcpServer[]): string {
  const counts = new Map<McpAgent, number>()
  for (const server of servers) {
    counts.set(server.agent, (counts.get(server.agent) ?? 0) + 1)
  }
  return [...counts].map(([agent, count]) => `${MCP_AGENT_LABELS[agent]}: ${count}`).join(', ')
}

/** What "Move all to Orca" moves: each agent's global servers; a project-scoped one stays put. */
export function movableAgentMcpServersOf(
  servers: readonly AgentMcpServer[]
): { agent: McpAgent; names: string[] }[] {
  const byAgent = new Map<McpAgent, string[]>()
  for (const server of servers) {
    if (server.project === null) {
      byAgent.set(server.agent, [...(byAgent.get(server.agent) ?? []), server.name])
    }
  }
  return [...byAgent].map(([agent, names]) => ({ agent, names }))
}
