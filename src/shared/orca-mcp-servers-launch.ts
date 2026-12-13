import type { OrcaMcpServer } from './orca-mcp-servers'

/** What a new session needs to get Orca's own servers: args after the executable, and env. */
export type OrcaMcpServersLaunch = { args: string[]; env: Record<string, string> }

const NO_LAUNCH: OrcaMcpServersLaunch = { args: [], env: {} }

// Why one env name per value: two servers may set the same key to different tokens.
const envNameOf = (serverIndex: number, kind: 'E' | 'H', valueIndex: number): string =>
  `ORCA_MCP_${serverIndex}_${kind}${valueIndex}`

/**
 * Claude's inline `--mcp-config`. Why `${…}` placeholders: Claude expands them from the env, so a
 * token never sits on the command line, and the same args work over SSH with no file to copy.
 */
export function claudeOrcaMcpServersLaunchOf(
  servers: readonly OrcaMcpServer[]
): OrcaMcpServersLaunch {
  if (servers.length === 0) {
    return NO_LAUNCH
  }
  const env: Record<string, string> = {}
  const placeholders = (values: Record<string, string>, index: number, kind: 'E' | 'H') =>
    Object.fromEntries(
      Object.entries(values).map(([key, value], valueIndex) => {
        const name = envNameOf(index, kind, valueIndex)
        env[name] = value
        return [key, `\${${name}}`]
      })
    )
  const mcpServers = Object.fromEntries(
    servers.map((server, index) => [
      server.name,
      server.transport === 'http'
        ? { type: 'http', url: server.url, headers: placeholders(server.headers, index, 'H') }
        : { command: server.command, args: server.args, env: placeholders(server.env, index, 'E') }
    ])
  )
  return { args: ['--mcp-config', JSON.stringify({ mcpServers })], env }
}

/** The servers as Claude config entries with their real values, for a 0600 grant file. */
export function claudeOrcaMcpServerDefinitionsOf(
  servers: readonly OrcaMcpServer[]
): Record<string, unknown> {
  return Object.fromEntries(
    servers.map((server) => [
      server.name,
      server.transport === 'http'
        ? { type: 'http', url: server.url, headers: server.headers }
        : { command: server.command, args: server.args, env: server.env }
    ])
  )
}

const tomlString = (value: string): string => JSON.stringify(value)
const tomlArray = (values: readonly string[]): string => `[${values.map(tomlString).join(',')}]`

/**
 * Codex's `-c` overrides. Why `env_vars` and `env_http_headers`: they name env vars Codex reads
 * the values from, so no token sits on the command line. Codex forwards an env var by its own
 * name, so a stdio server's values ride under their real keys.
 */
export function codexOrcaMcpServersLaunchOf(
  servers: readonly OrcaMcpServer[]
): OrcaMcpServersLaunch {
  const args: string[] = []
  const env: Record<string, string> = {}
  servers.forEach((server, index) => {
    const at = `mcp_servers.${server.name}`
    if (server.transport === 'http') {
      args.push('-c', `${at}.url=${tomlString(server.url)}`)
      const headers = Object.entries(server.headers).map(([key, value], valueIndex) => {
        const name = envNameOf(index, 'H', valueIndex)
        env[name] = value
        return `${tomlString(key)}=${tomlString(name)}`
      })
      if (headers.length > 0) {
        args.push('-c', `${at}.env_http_headers={${headers.join(',')}}`)
      }
      return
    }
    args.push('-c', `${at}.command=${tomlString(server.command)}`)
    args.push('-c', `${at}.args=${tomlArray(server.args)}`)
    const keys = Object.keys(server.env)
    if (keys.length > 0) {
      Object.assign(env, server.env)
      args.push('-c', `${at}.env_vars=${tomlArray(keys)}`)
    }
  })
  return { args, env }
}
