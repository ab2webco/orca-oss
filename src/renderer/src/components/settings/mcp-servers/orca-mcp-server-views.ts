// Orca's own MCP store ("Yours") in the shapes upstream's catalog and tool editor read and write.
import type { BotToolDetails, BotToolInput } from '../../../../../shared/bot-tools'
import { ALL_MCP_SERVER_WORKSPACES } from '../../../../../shared/mcp-servers/mcp-servers'
import type {
  OrcaMcpServer,
  OrcaMcpServerInput,
  OrcaMcpServerSaveResult
} from '../../../../../shared/orca-mcp-servers'
import type { McpServerView } from '@/runtime/mcp-servers/mcp-servers-client'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'

/** A saved server as the catalog's rows read it: its URL or command line, on for every agent. */
export function orcaMcpServerView(server: OrcaMcpServer): McpServerView {
  const http = server.transport === 'http'
  return {
    id: server.id,
    name: server.name,
    detail: http ? server.url : [server.command, ...server.args].join(' '),
    transport: http ? 'http' : 'command',
    remote: http && Object.keys(server.headers).length === 0,
    agentsOff: [],
    workspaces: ALL_MCP_SERVER_WORKSPACES,
    sharedProcess: false
  }
}

/** A saved server as the editor's starting point: every saved value configured, none shown. */
export function orcaMcpServerDetails(server: OrcaMcpServer): BotToolDetails {
  const masked = (values: Record<string, string>) =>
    Object.keys(values).map((key) => ({ key, configured: true }))
  return {
    version: server.id,
    server:
      server.transport === 'http'
        ? { name: server.name, url: server.url, transport: 'http', headers: masked(server.headers) }
        : {
            name: server.name,
            command: server.command,
            args: server.args,
            env: masked(server.env)
          }
  }
}

/**
 * What the store saves for an editor's input. Why a kept row sends the listed value: the list holds
 * each secret masked, and the store reads its own mask back as "unchanged".
 */
export function orcaMcpServerInputOfTool(
  input: BotToolInput,
  saved?: OrcaMcpServer
): OrcaMcpServerInput {
  const values = (
    rows: readonly { key: string; value?: string; keep?: true }[],
    kept: Record<string, string> | undefined
  ): Record<string, string> =>
    Object.fromEntries(
      rows.flatMap((row) => {
        const value = row.keep ? kept?.[row.key] : row.value
        return value === undefined ? [] : [[row.key, value]]
      })
    )
  const base = { ...(saved ? { id: saved.id } : {}), name: input.name }
  return 'url' in input
    ? {
        ...base,
        transport: 'http',
        command: '',
        args: [],
        url: input.url,
        env: {},
        headers: values(input.headers, saved?.headers)
      }
    : {
        ...base,
        transport: 'stdio',
        command: input.command,
        args: input.args,
        url: '',
        env: values(input.env, saved?.env),
        headers: {}
      }
}

/** Saves through the store; a refusal throws in the words the editor shows under its fields. */
export async function saveOrcaMcpServer(input: OrcaMcpServerInput): Promise<OrcaMcpServer> {
  const result: OrcaMcpServerSaveResult = await window.api.orcaMcpServers.save(input)
  if (result.ok) {
    return result.server
  }
  throw new RuntimeRpcCallError({
    id: 'orca-mcp-servers.save',
    ok: false,
    error: { code: 'runtime_error', message: result.error }
  })
}
