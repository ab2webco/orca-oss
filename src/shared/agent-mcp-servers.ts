export type McpAgent = 'claude' | 'codex'

/** One MCP server an agent's own config lists. No env, args or headers: those can hold tokens. */
export type AgentMcpServer = {
  agent: McpAgent
  name: string
  transport: 'stdio' | 'http' | 'unknown'
  /** The command's program, or the URL's origin; empty when the entry names neither. */
  detail: string
  /** The project path the entry is scoped to, null for the agent's global config. */
  project: string | null
}

export type AgentMcpServersRead = {
  servers: AgentMcpServer[]
  /** An agent whose config exists but could not be read, so its servers are unknown, not none. */
  unreadable: { agent: McpAgent; reason: string }[]
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

function originOf(url: string): string {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}

function serverOf(
  agent: McpAgent,
  name: string,
  raw: unknown,
  project: string | null
): AgentMcpServer {
  const entry = isRecord(raw) ? raw : {}
  const command = text(entry.command)
  const url = text(entry.url)
  const program = command.split(/\s+/)[0] ?? ''
  return {
    agent,
    name,
    transport: command ? 'stdio' : url ? 'http' : 'unknown',
    detail: command ? program : originOf(url),
    project
  }
}

const serversOf = (agent: McpAgent, table: unknown, project: string | null): AgentMcpServer[] =>
  isRecord(table)
    ? Object.entries(table).map(([name, raw]) => serverOf(agent, name, raw, project))
    : []

/** The servers in a Claude `.claude.json`: user scope first, then each project's local scope. */
export function claudeMcpServersOf(content: string): AgentMcpServer[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    return []
  }
  if (!isRecord(parsed)) {
    return []
  }
  const projects = isRecord(parsed.projects) ? parsed.projects : {}
  return [
    ...serversOf('claude', parsed.mcpServers, null),
    ...Object.entries(projects).flatMap(([path, project]) =>
      serversOf('claude', isRecord(project) ? project.mcpServers : null, path)
    )
  ]
}

const TABLE_HEADER = /^\[\s*mcp_servers\s*\.\s*(?:"([^"]+)"|([A-Za-z0-9_-]+))\s*\]\s*(?:#.*)?$/
const OTHER_HEADER = /^\[/
const KEY_VALUE = /^(command|url)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')/

/** The servers in a Codex `config.toml`, read from its `[mcp_servers.<name>]` tables. */
export function codexMcpServersOf(content: string): AgentMcpServer[] {
  const servers: AgentMcpServer[] = []
  let current: { name: string; command: string; url: string } | null = null
  const close = (): void => {
    if (current) {
      servers.push(serverOf('codex', current.name, current, null))
    }
    current = null
  }
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim()
    const header = TABLE_HEADER.exec(line)
    if (header) {
      close()
      current = { name: header[1] ?? header[2], command: '', url: '' }
    } else if (OTHER_HEADER.test(line)) {
      // Why: `[mcp_servers.x.env]` and every other table end the server's own keys.
      close()
    } else if (current) {
      const pair = KEY_VALUE.exec(line)
      if (pair) {
        current[pair[1] as 'command' | 'url'] = pair[2] ?? pair[3] ?? ''
      }
    }
  }
  close()
  return servers
}
