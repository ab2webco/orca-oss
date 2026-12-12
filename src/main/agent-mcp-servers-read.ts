import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  claudeMcpServersOf,
  codexMcpServersOf,
  type AgentMcpServer,
  type AgentMcpServersRead,
  type McpAgent
} from '../shared/agent-mcp-servers'
import { claudeConfigFilePathOf } from './claude-accounts/claude-folder-trust'
import { getSshFilesystemProvider } from './providers/ssh-filesystem-dispatch'
import { readRemoteTextFile, resolveRemoteHome } from './remote-agent-trust-presets'

type Source = { agent: McpAgent; read: () => Promise<string> }

const PARSERS: Record<McpAgent, (content: string) => AgentMcpServer[]> = {
  claude: claudeMcpServersOf,
  codex: codexMcpServersOf
}

/** Reads each agent's config; a missing file is no servers, an unreadable one is reported. */
export async function readAgentMcpServersFrom(sources: Source[]): Promise<AgentMcpServersRead> {
  const result: AgentMcpServersRead = { servers: [], unreadable: [] }
  for (const source of sources) {
    try {
      result.servers.push(...PARSERS[source.agent](await source.read()))
    } catch (error) {
      result.unreadable.push({
        agent: source.agent,
        reason: error instanceof Error ? error.message : String(error)
      })
    }
  }
  return result
}

const localText = (path: string) => async (): Promise<string> => {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return ''
    }
    throw error
  }
}

/** The servers this machine's agents list, or the SSH host's when a connection is named. */
export async function readAgentMcpServers(
  connectionId: string | null
): Promise<AgentMcpServersRead> {
  if (!connectionId) {
    const codexHome = process.env.CODEX_HOME?.trim() || join(homedir(), '.codex')
    return readAgentMcpServersFrom([
      { agent: 'claude', read: localText(claudeConfigFilePathOf(process.env)) },
      { agent: 'codex', read: localText(join(codexHome, 'config.toml')) }
    ])
  }
  const home = await resolveRemoteHome(connectionId)
  const fs = getSshFilesystemProvider(connectionId)
  if (!home || !fs) {
    const reason = 'the SSH host is not connected'
    return {
      servers: [],
      unreadable: [
        { agent: 'claude', reason },
        { agent: 'codex', reason }
      ]
    }
  }
  return readAgentMcpServersFrom([
    { agent: 'claude', read: () => readRemoteTextFile(fs, `${home}/.claude.json`) },
    { agent: 'codex', read: () => readRemoteTextFile(fs, `${home}/.codex/config.toml`) }
  ])
}
