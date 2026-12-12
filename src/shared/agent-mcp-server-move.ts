import type { McpAgent } from './agent-mcp-servers'
import type { OrcaMcpServerInput } from './orca-mcp-servers'

/** A server's full definition, ready for Orca's store, or why Orca cannot keep it unchanged. */
export type AgentMcpServerDefinition =
  | { ok: true; server: OrcaMcpServerInput }
  | { ok: false; reason: string }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const stringRecordOf = (value: unknown): Record<string, string> | null =>
  value === undefined
    ? {}
    : isRecord(value) && Object.values(value).every((one) => typeof one === 'string')
      ? (value as Record<string, string>)
      : null

const STDIO_KEYS = new Set(['type', 'command', 'args', 'env'])
const HTTP_KEYS = new Set(['type', 'url', 'headers'])

/** One server from its raw keys. Why refuse extra keys: moving must not drop a setting silently. */
function definitionOf(name: string, raw: Record<string, unknown>): AgentMcpServerDefinition {
  const type = raw.type ?? (raw.url !== undefined ? 'http' : 'stdio')
  const isHttp = type === 'http' || type === 'streamable_http'
  if (!isHttp && type !== 'stdio') {
    return { ok: false, reason: `Orca keeps stdio and http servers, not ${String(type)}` }
  }
  const extra = Object.keys(raw).filter((key) => !(isHttp ? HTTP_KEYS : STDIO_KEYS).has(key))
  if (extra.length > 0) {
    return { ok: false, reason: `it has settings Orca does not keep: ${extra.join(', ')}` }
  }
  const args = raw.args ?? []
  const env = stringRecordOf(raw.env)
  const headers = stringRecordOf(raw.headers)
  if (!Array.isArray(args) || !args.every((one) => typeof one === 'string') || !env || !headers) {
    return { ok: false, reason: 'Orca cannot read its values exactly' }
  }
  return {
    ok: true,
    server: {
      name,
      transport: isHttp ? 'http' : 'stdio',
      command: typeof raw.command === 'string' ? raw.command : '',
      args,
      url: typeof raw.url === 'string' ? raw.url : '',
      env: isHttp ? {} : env,
      headers: isHttp ? headers : {}
    }
  }
}

const parseClaude = (content: string): Record<string, unknown> | null => {
  try {
    const parsed: unknown = JSON.parse(content)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function claudeDefinitionOf(content: string, name: string): AgentMcpServerDefinition {
  const servers = parseClaude(content)?.mcpServers
  const raw = isRecord(servers) ? servers[name] : undefined
  return isRecord(raw) ? definitionOf(name, raw) : { ok: false, reason: 'it is not in the config' }
}

/** The config without these user-scope servers; Claude writes its file as 2-space JSON. */
function claudeWithout(content: string, names: readonly string[]): string {
  const parsed = parseClaude(content)
  if (!parsed || !isRecord(parsed.mcpServers)) {
    return content
  }
  const servers = { ...parsed.mcpServers }
  names.forEach((name) => delete servers[name])
  return `${JSON.stringify({ ...parsed, mcpServers: servers }, null, 2)}\n`
}

const HEADER =
  /^\s*\[\s*mcp_servers\s*\.\s*(?:"([^"]+)"|([A-Za-z0-9_-]+))\s*(?:\.\s*([A-Za-z0-9_-]+))?\s*\]\s*(?:#.*)?$/
const ANY_HEADER = /^\s*\[/

/** A one-line TOML value: a string, an array of strings, or an inline table of strings. */
function tomlValueOf(text: string): unknown {
  const value = text.replace(/\s+#[^"']*$/, '').trim()
  const single = /^'([^']*)'$/.exec(value)
  if (single) {
    return single[1]
  }
  if (value.startsWith('{') && value.endsWith('}')) {
    const table: Record<string, unknown> = {}
    for (const pair of value.slice(1, -1).split(/,(?=(?:[^"']|"[^"]*"|'[^']*')*$)/)) {
      const at = pair.indexOf('=')
      if (pair.trim() === '') {
        continue
      }
      if (at === -1) {
        return undefined
      }
      table[
        pair
          .slice(0, at)
          .trim()
          .replace(/^"(.*)"$/, '$1')
      ] = tomlValueOf(pair.slice(at + 1))
    }
    return table
  }
  try {
    // Why JSON: TOML basic strings and string arrays use JSON's quoting and escapes.
    return JSON.parse(value.replace(/'([^']*)'/g, (_all, inner: string) => JSON.stringify(inner)))
  } catch {
    return undefined
  }
}

/** The lines of one server's tables, keyed by sub-table ('' for its own keys). */
function codexTablesOf(content: string, name: string): Map<string, string[]> | null {
  const tables = new Map<string, string[]>()
  let current: string | null = null
  for (const line of content.split(/\r?\n/)) {
    const header = HEADER.exec(line)
    if (header && (header[1] ?? header[2]) === name) {
      current = header[3] ?? ''
      tables.set(current, [])
    } else if (ANY_HEADER.test(line)) {
      current = null
    } else if (current !== null && line.trim() !== '' && !line.trim().startsWith('#')) {
      tables.get(current)?.push(line)
    }
  }
  return tables.size > 0 ? tables : null
}

function codexDefinitionOf(content: string, name: string): AgentMcpServerDefinition {
  const tables = codexTablesOf(content, name)
  if (!tables) {
    return { ok: false, reason: 'it is not in the config' }
  }
  const raw: Record<string, unknown> = {}
  for (const [sub, lines] of tables) {
    const target: Record<string, unknown> =
      sub === '' ? raw : ((raw[sub] = {}) as Record<string, unknown>)
    for (const line of lines) {
      const at = line.indexOf('=')
      const value = at === -1 ? undefined : tomlValueOf(line.slice(at + 1))
      if (value === undefined) {
        return { ok: false, reason: 'Orca cannot read its values exactly' }
      }
      target[
        line
          .slice(0, at)
          .trim()
          .replace(/^"(.*)"$/, '$1')
      ] = value
    }
  }
  // Why: Codex names its http headers http_headers; Orca's store calls them headers.
  if (raw.http_headers !== undefined) {
    raw.headers = raw.http_headers
    delete raw.http_headers
  }
  return definitionOf(name, raw)
}

/** The config without these servers' tables, every other line kept as it was. */
function codexWithout(content: string, names: readonly string[]): string {
  const drop = new Set(names)
  let dropping = false
  const kept = content.split(/(?<=\n)/).filter((line) => {
    const header = HEADER.exec(line.trimEnd())
    if (header) {
      dropping = drop.has(header[1] ?? header[2])
    } else if (ANY_HEADER.test(line)) {
      dropping = false
    }
    return !dropping
  })
  return kept.join('')
}

export const agentMcpServerDefinitionOf = (
  agent: McpAgent,
  content: string,
  name: string
): AgentMcpServerDefinition =>
  agent === 'claude' ? claudeDefinitionOf(content, name) : codexDefinitionOf(content, name)

export const agentMcpConfigWithout = (
  agent: McpAgent,
  content: string,
  names: readonly string[]
): string => (agent === 'claude' ? claudeWithout(content, names) : codexWithout(content, names))
