import { ipcMain } from 'electron'
import { readAgentMcpServers } from '../agent-mcp-servers-read'
import type { AgentMcpServersRead } from '../../shared/agent-mcp-servers'

/** The MCP servers the agents on this machine, or on an SSH host, list in their own configs. */
export function registerAgentMcpServersHandlers(): void {
  ipcMain.removeHandler('agentMcpServers:list')
  ipcMain.handle(
    'agentMcpServers:list',
    async (_event, args?: { connectionId?: string }): Promise<AgentMcpServersRead> => {
      const connectionId = typeof args?.connectionId === 'string' ? args.connectionId.trim() : ''
      return readAgentMcpServers(connectionId || null)
    }
  )
}
