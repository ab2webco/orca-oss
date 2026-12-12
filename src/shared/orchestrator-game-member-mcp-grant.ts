import { GAME_MCP_SERVER_NAME_MAX } from './orchestrator-game-member-mcp'

export const GAME_MCP_GRANT_MAX = 20

const keyOf = (name: string): string => name.trim().toLowerCase()

/** The servers `--mcp a,b` names, `[]` for `none`, or null when the list cannot be read. */
export function parseGameMcpGrant(text: string): string[] | null {
  if (keyOf(text) === 'none') {
    return []
  }
  const names = [...new Set(text.split(',').map((one) => one.trim()))]
  return names.length <= GAME_MCP_GRANT_MAX &&
    names.every((one) => one !== '' && one.length <= GAME_MCP_SERVER_NAME_MAX)
    ? names
    : null
}

/** Why a grant cannot be honored on the host and account that would run it, or null when it can. */
export function gameMcpGrantRefusalOf(args: {
  ticket: string
  grant: readonly string[]
  where: string
  inventory: { servers: readonly string[]; connectors: readonly string[] }
  /** What named the grant: `--mcp`, or the orca.yaml key that gave it. */
  source?: string
}): string | null {
  const present = new Set(args.inventory.servers.map(keyOf))
  const missing = args.grant.filter((name) => !present.has(keyOf(name)))
  if (missing.length === 0) {
    return null
  }
  const has = args.inventory.servers.length > 0 ? args.inventory.servers.join(', ') : 'none'
  // Why: Claude loads claude.ai connectors from the account, never from an --mcp-config file.
  const connectors = args.inventory.connectors.length
    ? ` claude.ai connectors (${args.inventory.connectors.join(', ')}) cannot be granted one by one.`
    : ''
  return `${args.ticket}: ${args.source ?? '--mcp'} names ${missing.join(', ')}, which ${args.where} does not have (it has ${has}).${connectors} Name servers it has, or --mcp none.`
}

/** The granted servers' definitions under their own names, and the granted names none matched. */
export function grantedMcpServersOf(
  grant: readonly string[],
  definitions: Readonly<Record<string, unknown>>
): { servers: Record<string, unknown>; missing: string[] } {
  const byKey = new Map(Object.keys(definitions).map((name) => [keyOf(name), name]))
  const servers: Record<string, unknown> = {}
  const missing: string[] = []
  for (const name of grant) {
    const own = byKey.get(keyOf(name))
    if (own === undefined) {
      missing.push(name)
    } else {
      servers[own] = definitions[own]
    }
  }
  return { servers, missing }
}

/** The Claude args that load only the servers in `configPath`, ignoring every other MCP source. */
export function claudeMcpGrantArgsOf(configPath: string): string[] {
  return ['--mcp-config', configPath, '--strict-mcp-config']
}
