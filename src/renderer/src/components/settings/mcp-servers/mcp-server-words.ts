// ORCA-1718 stand-in: the MCP wording helpers upstream's chat tray and Add an MCP server use.
import type { McpServer } from '../../../../../shared/mcp-servers/mcp-servers'
import { MCP_SERVER_CATALOG } from '../../../../../shared/mcp-servers/mcp-server-catalog'
import { botToolTitle } from '../../../../../shared/bots/bot-tool-labels'

/** linear → Linear (the catalog's own name), my-tool → My tool. */
export function mcpServerTitle(name: string): string {
  return MCP_SERVER_CATALOG.find((entry) => entry.id === name)?.name ?? botToolTitle(name)
}

/** The address without its scheme, or the command line. */
export function mcpServerLine(server: Pick<McpServer, 'detail' | 'transport'>): string {
  return server.transport === 'http' ? server.detail.replace(/^https?:\/\//i, '') : server.detail
}

export function urlHost(detail: string): string {
  try {
    return new URL(detail).host
  } catch {
    return detail
  }
}
