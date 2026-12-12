import { ipcMain } from 'electron'
import { readAgentMcpServers } from '../agent-mcp-servers-read'
import {
  agentConfigFileOf,
  moveAgentMcpServers,
  type AgentMcpMoveResult
} from '../agent-mcp-server-move'
import type { AgentMcpServersRead, McpAgent } from '../../shared/agent-mcp-servers'
import { orcaMcpServersStore } from '../orca-mcp-servers-store'

const connectionOf = (args?: { connectionId?: unknown }): string | null =>
  typeof args?.connectionId === 'string' && args.connectionId.trim()
    ? args.connectionId.trim()
    : null

/** The MCP servers the agents on this machine, or on an SSH host, list in their own configs. */
export function registerAgentMcpServersHandlers(): void {
  ipcMain.removeHandler('agentMcpServers:list')
  ipcMain.removeHandler('agentMcpServers:move')
  ipcMain.handle(
    'agentMcpServers:list',
    async (_event, args?: { connectionId?: string }): Promise<AgentMcpServersRead> =>
      readAgentMcpServers(connectionOf(args))
  )
  // Why names, not definitions: the renderer never sees a server's env or headers.
  ipcMain.handle(
    'agentMcpServers:move',
    async (
      _event,
      args: { connectionId?: string; agent?: unknown; names?: unknown }
    ): Promise<AgentMcpMoveResult> => {
      const agent: McpAgent | null =
        args?.agent === 'claude' || args?.agent === 'codex' ? args.agent : null
      const names = Array.isArray(args?.names)
        ? args.names.filter((one): one is string => typeof one === 'string')
        : []
      if (agent === null || names.length === 0) {
        throw new Error('Name an agent and at least one server to move')
      }
      return moveAgentMcpServers({
        agent,
        names,
        file: await agentConfigFileOf(agent, connectionOf(args)),
        store: orcaMcpServersStore()
      })
    }
  )
}
